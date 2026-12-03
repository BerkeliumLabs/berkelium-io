use std::convert::Infallible;
use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header};
use axum::middleware::{self, Next};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use rust_embed::Embed;
use serde::Deserialize;
use tokio_stream::StreamExt;
use tokio_stream::wrappers::BroadcastStream;

use crate::analytics::{self, AnalyticsFilters};
use crate::dialog::{self, DialogError};
use crate::litert;
use crate::logs;
use crate::models;
use crate::prereqs;
use crate::proxy;
use crate::secrets;
use crate::settings::{self, AppSettings};
use crate::state::AppState;
use crate::sysinfo_probe;

#[derive(Embed)]
#[folder = "dist/"]
#[allow_missing = true]
struct WebAssets;

#[derive(Clone, Copy)]
struct SecurityConfig {
    bound_port: u16,
}

struct ApiError(StatusCode, String);

impl ApiError {
    fn bad_request(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }

    fn internal(msg: impl Into<String>) -> Self {
        Self(StatusCode::INTERNAL_SERVER_ERROR, msg.into())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, self.1).into_response()
    }
}

pub fn build_control_plane_router(state: Arc<AppState>, bound_port: u16) -> Router {
    let api_routes = Router::new()
        .route("/prereqs", get(get_prereqs_handler))
        .route("/prereqs/bootstrap", post(bootstrap_prereqs_handler))
        .route("/engine/ensure", post(ensure_engine_handler))
        .route("/engine/status", get(get_engine_status_handler))
        .route("/engine/restart", post(restart_engine_handler))
        .route("/models", get(list_models_handler))
        .route("/models/hf-files", post(list_hf_files_handler))
        .route("/models/pull", post(pull_model_handler))
        .route("/models/import", post(import_model_handler))
        .route("/models/job/cancel", post(cancel_model_job_handler))
        .route("/models/job", get(get_model_job_handler))
        .route("/models/{*id}", delete(remove_model_handler))
        .route("/logs", get(get_logs_handler).delete(clear_logs_handler))
        .route("/system/specs", get(get_system_specs_handler))
        .route("/system/limits", get(get_config_limits_handler))
        .route("/system/metrics", get(get_runtime_metrics_handler))
        .route("/settings", get(get_settings_handler).put(save_settings_handler))
        .route("/settings/port-available", get(check_port_available_handler))
        .route("/settings/apply-ports", post(apply_port_changes_handler))
        .route(
            "/secrets/hf-token",
            get(get_hf_token_status_handler)
                .put(set_hf_token_handler)
                .delete(clear_hf_token_handler)
                .layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route("/proxy/status", get(get_proxy_status_handler))
        .route("/proxy/restart", post(restart_proxy_handler))
        .route("/analytics/query", post(get_analytics_handler))
        .route("/dialog/open-file", post(open_file_dialog_handler))
        .route("/events", get(events_handler))
        .fallback(api_not_found_handler);

    Router::new()
        .nest("/api", api_routes)
        .fallback(static_handler)
        .with_state(state)
        .layer(middleware::from_fn_with_state(
            SecurityConfig { bound_port },
            localhost_security_middleware,
        ))
}

async fn api_not_found_handler() -> impl IntoResponse {
    (StatusCode::NOT_FOUND, "API endpoint not found")
}

async fn static_handler(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let target = if path.is_empty() { "index.html" } else { path };

    if let Some(file) = WebAssets::get(target) {
        let mime = mime_guess::from_path(target).first_or_octet_stream();
        return ([(header::CONTENT_TYPE, mime.as_ref())], file.data).into_response();
    }

    match WebAssets::get("index.html") {
        Some(index) => (
            [(header::CONTENT_TYPE, "text/html; charset=utf-8")],
            index.data,
        )
            .into_response(),
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            "Frontend assets not embedded. Run 'pnpm build' before building, or open Vite dev server at http://localhost:1420.",
        )
            .into_response(),
    }
}

fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1"
    )
}

fn parse_host_and_port(raw: &str) -> Option<(String, Option<u16>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.contains('@')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.chars().any(char::is_whitespace)
    {
        return None;
    }

    if let Some(rest) = trimmed.strip_prefix('[') {
        let end = rest.find(']')?;
        let host = &rest[..end];
        let after = &rest[end + 1..];
        if after.is_empty() {
            return Some((host.to_string(), None));
        }
        let port_str = after.strip_prefix(':')?;
        let port = port_str.parse::<u16>().ok()?;
        return Some((host.to_string(), Some(port)));
    }

    if let Some((host, port_str)) = trimmed.rsplit_once(':') {
        if host.contains(':') {
            // Unbracketed IPv6 without port
            return Some((trimmed.to_string(), None));
        }
        let port = port_str.parse::<u16>().ok()?;
        return Some((host.to_string(), Some(port)));
    }

    Some((trimmed.to_string(), None))
}

fn is_valid_host_header(headers: &HeaderMap, bound_port: u16) -> bool {
    let mut host_values = headers.get_all(header::HOST).iter();
    let Some(first) = host_values.next() else {
        return false;
    };
    if host_values.next().is_some() {
        return false;
    }
    let Ok(raw) = first.to_str() else {
        return false;
    };
    let Some((host, port)) = parse_host_and_port(raw) else {
        return false;
    };
    if !is_loopback_host(&host) {
        return false;
    }
    match port {
        Some(p) => p == bound_port,
        None => bound_port == 80,
    }
}

fn is_valid_origin_header(raw: &str, bound_port: u16) -> bool {
    let trimmed = raw.trim();
    if trimmed.eq_ignore_ascii_case("null") {
        return false;
    }
    let Some(rest) = trimmed.strip_prefix("http://") else {
        return false;
    };
    let Some((host, port)) = parse_host_and_port(rest) else {
        return false;
    };
    if !is_loopback_host(&host) {
        return false;
    }
    let effective_port = port.unwrap_or(80);
    if effective_port == bound_port {
        return true;
    }
    #[cfg(debug_assertions)]
    if effective_port == 1420 {
        return true;
    }
    false
}

fn is_valid_sec_fetch_site(headers: &HeaderMap, method: &Method) -> bool {
    let Some(raw) = headers.get("sec-fetch-site") else {
        return true;
    };
    let Ok(val) = raw.to_str() else {
        return false;
    };
    match val.trim().to_ascii_lowercase().as_str() {
        "same-origin" => true,
        "none" => *method == Method::GET || *method == Method::HEAD,
        _ => false,
    }
}

async fn localhost_security_middleware(
    State(cfg): State<SecurityConfig>,
    req: Request,
    next: Next,
) -> Response {
    if !is_valid_host_header(req.headers(), cfg.bound_port) {
        return (StatusCode::FORBIDDEN, "Forbidden: invalid Host header").into_response();
    }

    if let Some(origin) = req.headers().get(header::ORIGIN) {
        let Ok(origin_str) = origin.to_str() else {
            return (StatusCode::FORBIDDEN, "Forbidden: invalid Origin header").into_response();
        };
        if !is_valid_origin_header(origin_str, cfg.bound_port) {
            return (StatusCode::FORBIDDEN, "Forbidden: untrusted Origin").into_response();
        }
    }

    let is_api = req.uri().path().starts_with("/api");
    if is_api && !is_valid_sec_fetch_site(req.headers(), req.method()) {
        return (
            StatusCode::FORBIDDEN,
            "Forbidden: cross-site API request rejected",
        )
            .into_response();
    }

    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' http://127.0.0.1:* http://localhost:*; img-src 'self' data: blob:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
        ),
    );
    if is_api && !headers.contains_key(header::CACHE_CONTROL) {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    resp
}

// --- API Handlers ---

#[derive(Deserialize)]
struct BootstrapBody {
    uv_install_consent: bool,
}

async fn get_prereqs_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<prereqs::PrerequisiteStatus>, ApiError> {
    prereqs::check_prerequisites(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn bootstrap_prereqs_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<BootstrapBody>,
) -> Result<Json<prereqs::BootstrapResult>, ApiError> {
    prereqs::bootstrap_prerequisites(&state, body.uv_install_consent)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn ensure_engine_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<crate::state::EngineStatus>, ApiError> {
    litert::ensure_engine_running(state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_engine_status_handler(
    State(state): State<Arc<AppState>>,
) -> Json<crate::state::EngineStatus> {
    Json(litert::get_engine_status(&state))
}

async fn restart_engine_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<crate::state::EngineStatus>, ApiError> {
    litert::restart_managed_engine(state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn list_models_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<models::ModelListResult>, ApiError> {
    models::list_models(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

#[derive(Deserialize)]
struct HfFilesBody {
    repo_id: String,
}

async fn list_hf_files_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<HfFilesBody>,
) -> Result<Json<Vec<String>>, ApiError> {
    models::list_hf_repo_files(&state, body.repo_id)
        .await
        .map(Json)
        .map_err(ApiError::bad_request)
}

#[derive(Deserialize)]
struct PullModelBody {
    repo_id: String,
    model_file: Option<String>,
    alias: Option<String>,
}

async fn pull_model_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<PullModelBody>,
) -> Result<Json<crate::state::ModelJobStatus>, ApiError> {
    models::pull_model(state, body.repo_id, body.model_file, body.alias)
        .await
        .map(Json)
        .map_err(ApiError::bad_request)
}

#[derive(Deserialize)]
struct ImportModelBody {
    local_path: String,
    alias: Option<String>,
}

async fn import_model_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<ImportModelBody>,
) -> Result<Json<crate::state::ModelJobStatus>, ApiError> {
    models::import_model(state, body.local_path, body.alias)
        .await
        .map(Json)
        .map_err(ApiError::bad_request)
}

async fn cancel_model_job_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<crate::state::ModelJobStatus>, ApiError> {
    models::cancel_model_job(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_model_job_handler(
    State(state): State<Arc<AppState>>,
) -> Json<crate::state::ModelJobStatus> {
    Json(models::get_model_job_status(&state))
}

async fn remove_model_handler(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    models::remove_model(&state, id)
        .await
        .map(|()| StatusCode::NO_CONTENT)
        .map_err(ApiError::bad_request)
}

async fn get_logs_handler(
    State(state): State<Arc<AppState>>,
) -> Json<Vec<crate::state::LogEntry>> {
    Json(logs::get_logs(&state))
}

async fn clear_logs_handler(State(state): State<Arc<AppState>>) -> StatusCode {
    logs::clear_logs(&state);
    StatusCode::NO_CONTENT
}

#[derive(Deserialize)]
struct SpecsQuery {
    refresh: Option<bool>,
}

async fn get_system_specs_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<SpecsQuery>,
) -> Result<Json<sysinfo_probe::SystemSpecs>, ApiError> {
    sysinfo_probe::get_system_specs(&state, query.refresh)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_config_limits_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<sysinfo_probe::ConfigLimits>, ApiError> {
    sysinfo_probe::get_config_limits(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_runtime_metrics_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<sysinfo_probe::RuntimeMetrics>, ApiError> {
    sysinfo_probe::get_runtime_metrics(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_settings_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<settings::LoadSettingsResult>, ApiError> {
    settings::get_settings(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn save_settings_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AppSettings>,
) -> Result<Json<settings::SaveSettingsResult>, ApiError> {
    settings::save_settings(&state, body)
        .await
        .map(Json)
        .map_err(ApiError::bad_request)
}

#[derive(Deserialize)]
struct PortQuery {
    field: String,
    port: u16,
}

async fn check_port_available_handler(
    State(state): State<Arc<AppState>>,
    Query(query): Query<PortQuery>,
) -> Result<Json<bool>, ApiError> {
    settings::check_port_available(&state, query.field, query.port)
        .map(Json)
        .map_err(ApiError::bad_request)
}

async fn apply_port_changes_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AppSettings>,
) -> Result<Json<settings::ApplyPortChangesResult>, ApiError> {
    settings::apply_port_changes(state, body)
        .await
        .map(Json)
        .map_err(ApiError::bad_request)
}

async fn get_hf_token_status_handler(
    State(state): State<Arc<AppState>>,
) -> Json<secrets::TokenStatus> {
    Json(secrets::get_hf_token_status(&state))
}

#[derive(Deserialize)]
struct SetTokenBody {
    token: String,
}

async fn set_hf_token_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SetTokenBody>,
) -> Result<Json<secrets::TokenStatus>, ApiError> {
    secrets::set_hf_token(&state, body.token)
        .map(Json)
        .map_err(ApiError::bad_request)
}

async fn clear_hf_token_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<secrets::TokenStatus>, ApiError> {
    secrets::clear_hf_token(&state)
        .map(Json)
        .map_err(ApiError::internal)
}

async fn get_proxy_status_handler(
    State(state): State<Arc<AppState>>,
) -> Json<crate::state::ProxyStatus> {
    Json(proxy::get_proxy_status(&state))
}

async fn restart_proxy_handler(
    State(state): State<Arc<AppState>>,
) -> Result<Json<crate::state::ProxyStatus>, ApiError> {
    proxy::restart_proxy(&state)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

#[derive(Deserialize)]
struct AnalyticsQueryBody {
    filters: AnalyticsFilters,
    page: u32,
    page_size: u32,
}

async fn get_analytics_handler(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AnalyticsQueryBody>,
) -> Result<Json<analytics::AnalyticsResult>, ApiError> {
    analytics::get_analytics(&state, body.filters, body.page, body.page_size)
        .await
        .map(Json)
        .map_err(ApiError::internal)
}

async fn open_file_dialog_handler(State(state): State<Arc<AppState>>) -> Response {
    match dialog::open_model_file_dialog(&state).await {
        Ok(resp) => Json(resp).into_response(),
        Err(DialogError::AlreadyOpen) => {
            (StatusCode::CONFLICT, "File dialog is already open").into_response()
        }
    }
}

async fn events_handler(State(state): State<Arc<AppState>>) -> Response {
    let rx = state.events.subscribe();
    let stream = BroadcastStream::new(rx).filter_map(|msg| match msg {
        Ok(server_event) => {
            let json = serde_json::to_string(&server_event).ok()?;
            Some(Ok::<Event, Infallible>(Event::default().data(json)))
        }
        Err(_) => None, // lagged receiver; keep stream open
    });

    let sse = Sse::new(stream).keep_alive(KeepAlive::default());
    let mut resp = sse.into_response();
    resp.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    resp.headers_mut().insert(
        header::HeaderName::from_static("x-accel-buffering"),
        HeaderValue::from_static("no"),
    );
    resp
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::events::ServerEvent;
    use crate::logs::LogSource;
    use crate::state::{ProxyLifecycleState, ProxyStatus};
    use axum::body::Body;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    fn test_app(port: u16) -> (Arc<AppState>, Router) {
        let state = Arc::new(AppState::default());
        let router = build_control_plane_router(Arc::clone(&state), port);
        (state, router)
    }

    fn host_req(method: Method, uri: &str, host: &str) -> Request<Body> {
        Request::builder()
            .method(method)
            .uri(uri)
            .header(header::HOST, host)
            .body(Body::empty())
            .unwrap()
    }

    #[tokio::test]
    async fn spa_routes_and_assets_serve_expected_content_types() {
        let (_state, router) = test_app(4173);

        for route in [
            "/",
            "/models",
            "/chat",
            "/embeddings",
            "/analytics",
            "/logs",
            "/settings",
        ] {
            let resp = router
                .clone()
                .oneshot(host_req(Method::GET, route, "127.0.0.1:4173"))
                .await
                .unwrap();

            if WebAssets::get("index.html").is_some() {
                assert_eq!(resp.status(), StatusCode::OK, "route {route}");
                let ct = resp
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .unwrap()
                    .to_str()
                    .unwrap();
                assert!(
                    ct.contains("text/html"),
                    "expected text/html for {route}, got {ct}"
                );
            } else {
                assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);
            }
        }

        if let Some(js_asset) = WebAssets::iter().find(|p| p.ends_with(".js")) {
            let uri = format!("/{js_asset}");
            let resp = router
                .oneshot(host_req(Method::GET, &uri, "127.0.0.1:4173"))
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::OK);
            let ct = resp
                .headers()
                .get(header::CONTENT_TYPE)
                .unwrap()
                .to_str()
                .unwrap();
            assert!(ct.contains("javascript"), "got {ct}");
        }
    }

    #[tokio::test]
    async fn api_routes_and_unknown_api_404_work() {
        let (state, router) = test_app(4173);
        state.push_log_entry(LogSource::Cli, "stdout", "hello control plane");

        let logs_resp = router
            .clone()
            .oneshot(host_req(Method::GET, "/api/logs", "localhost:4173"))
            .await
            .unwrap();
        assert_eq!(logs_resp.status(), StatusCode::OK);
        let body = logs_resp.into_body().collect().await.unwrap().to_bytes();
        let parsed: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(parsed.as_array().unwrap().len(), 1);

        let clear_resp = router
            .clone()
            .oneshot(host_req(Method::DELETE, "/api/logs", "127.0.0.1:4173"))
            .await
            .unwrap();
        assert_eq!(clear_resp.status(), StatusCode::NO_CONTENT);

        let unknown_api = router
            .oneshot(host_req(
                Method::GET,
                "/api/does-not-exist",
                "127.0.0.1:4173",
            ))
            .await
            .unwrap();
        assert_eq!(unknown_api.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn security_middleware_blocks_dns_rebinding_and_bad_origins() {
        let (_state, router) = test_app(4173);

        // Missing Host
        let no_host = Request::builder()
            .method(Method::GET)
            .uri("/api/logs")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            router.clone().oneshot(no_host).await.unwrap().status(),
            StatusCode::FORBIDDEN
        );

        // Evil Host / wrong port
        for bad_host in ["attacker.com", "127.0.0.1.evil.com:4173", "127.0.0.1:9999"] {
            let resp = router
                .clone()
                .oneshot(host_req(Method::GET, "/api/logs", bad_host))
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::FORBIDDEN, "host={bad_host}");
        }

        // Evil Origin
        for bad_origin in ["https://evil.example", "http://localhost.evil.com", "null"] {
            let req = Request::builder()
                .method(Method::POST)
                .uri("/api/models/job/cancel")
                .header(header::HOST, "127.0.0.1:4173")
                .header(header::ORIGIN, bad_origin)
                .body(Body::empty())
                .unwrap();
            let resp = router.clone().oneshot(req).await.unwrap();
            assert_eq!(resp.status(), StatusCode::FORBIDDEN, "origin={bad_origin}");
        }

        // Cross-site / same-site Sec-Fetch-Site rejected on /api/*
        for bad_fetch_site in ["cross-site", "same-site"] {
            let req = Request::builder()
                .method(Method::GET)
                .uri("/api/logs")
                .header(header::HOST, "127.0.0.1:4173")
                .header("sec-fetch-site", bad_fetch_site)
                .body(Body::empty())
                .unwrap();
            let resp = router.clone().oneshot(req).await.unwrap();
            assert_eq!(resp.status(), StatusCode::FORBIDDEN);
        }

        // Valid Origin + same-origin allowed
        let ok_req = Request::builder()
            .method(Method::GET)
            .uri("/api/proxy/status")
            .header(header::HOST, "localhost:4173")
            .header(header::ORIGIN, "http://localhost:4173")
            .header("sec-fetch-site", "same-origin")
            .body(Body::empty())
            .unwrap();
        assert_eq!(
            router.oneshot(ok_req).await.unwrap().status(),
            StatusCode::OK
        );
    }

    #[tokio::test]
    async fn sse_streams_events_recovers_from_lag_and_survives_proxy_restart() {
        let state = Arc::new(AppState {
            events: crate::events::EventBus::new(4),
            ..AppState::default()
        });
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = build_control_plane_router(Arc::clone(&state), port);

        let server_handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let mut resp = client
            .get(format!("http://127.0.0.1:{port}/api/events"))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let ct = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .unwrap()
            .to_str()
            .unwrap();
        assert!(ct.contains("text/event-stream"), "got {ct}");

        // Overflow capacity=4 to trigger BroadcastStreamRecvError::Lagged
        for i in 0..10 {
            state.events.emit(ServerEvent::ProxyStatus(ProxyStatus {
                state: ProxyLifecycleState::Running,
                port: 9000 + i,
                error: None,
            }));
        }

        // Trigger a real proxy start on ephemeral port 0 -> emits ProxyStatus
        state
            .proxy
            .start(0, None, Some(state.events.clone()))
            .unwrap();

        let mut received = String::new();
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(3);
        while tokio::time::Instant::now() < deadline {
            if let Ok(Some(chunk)) =
                tokio::time::timeout(std::time::Duration::from_millis(500), resp.chunk()).await
                    .unwrap_or(Ok(None))
            {
                received.push_str(&String::from_utf8_lossy(&chunk));
                if received.contains("\"proxy-status\"") {
                    break;
                }
            }
        }
        assert!(
            received.contains("\"proxy-status\""),
            "expected proxy-status SSE event, got: {received}"
        );

        state.proxy.shutdown();
        server_handle.abort();
    }
}
