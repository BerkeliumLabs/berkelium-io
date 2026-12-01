use std::net::SocketAddr;
use std::pin::Pin;
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{Request, State as AxumState};
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use bytes::{BufMut, Bytes, BytesMut};
use chrono::Utc;
use futures_util::Stream;
use serde_json::json;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use tower_http::cors::CorsLayer;

use crate::analytics::{AnalyticsStore, RequestTelemetry};
use crate::state::{AppState, ProxyLifecycleState, ProxyStatus};

const DEFAULT_CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const DEFAULT_TTFB_TIMEOUT: Duration = Duration::from_secs(300);
const MAX_CHAT_INSPECT_BYTES: usize = 32 * 1024 * 1024;
const MAX_NON_SSE_BODY_CAPTURE: usize = 4 * 1024 * 1024;
const MAX_SSE_LINE_BUFFER: usize = 1024 * 1024;

const HOP_BY_HOP_HEADERS: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailers",
    "transfer-encoding",
    "upgrade",
    "host",
];

#[cfg(test)]
pub fn proxy_address(host: &str, port: u16) -> SocketAddr {
    format!("{host}:{port}")
        .parse()
        .unwrap_or_else(|_| SocketAddr::from(([127, 0, 0, 1], port)))
}

enum ProxyJoin {
    Tokio(JoinHandle<()>),
    Tauri(tauri::async_runtime::JoinHandle<()>),
}

impl ProxyJoin {
    fn abort(&self) {
        match self {
            ProxyJoin::Tokio(h) => h.abort(),
            ProxyJoin::Tauri(h) => h.abort(),
        }
    }
}

struct RunningProxy {
    port: u16,
    shutdown_tx: Option<oneshot::Sender<()>>,
    join: ProxyJoin,
}

#[derive(Clone)]
struct ProxyRouterState {
    upstream_port: Arc<AtomicU16>,
    client: reqwest::Client,
    analytics: Option<Arc<AnalyticsStore>>,
    ttfb_timeout: Duration,
}

pub struct ProxyController {
    running: Mutex<Option<RunningProxy>>,
    upstream_port: Arc<AtomicU16>,
    status: Mutex<ProxyStatus>,
}

impl ProxyController {
    pub fn new(initial_upstream_port: u16) -> Self {
        Self {
            running: Mutex::new(None),
            upstream_port: Arc::new(AtomicU16::new(initial_upstream_port)),
            status: Mutex::new(ProxyStatus::default()),
        }
    }

    pub fn set_upstream_port(&self, port: u16) {
        self.upstream_port.store(port, Ordering::Release);
    }

    #[cfg(test)]
    pub fn upstream_port(&self) -> u16 {
        self.upstream_port.load(Ordering::Acquire)
    }

    pub fn status(&self) -> ProxyStatus {
        self.status
            .lock()
            .expect("proxy status lock poisoned")
            .clone()
    }

    fn update_status(&self, status: ProxyStatus, app: Option<&AppHandle>) {
        *self.status.lock().expect("proxy status lock poisoned") = status.clone();
        if let Some(handle) = app {
            let _ = handle.emit("proxy-status", status);
        }
    }

    /// Binds `127.0.0.1:<port>` synchronously so `AddrInUse` is detected immediately,
    /// swaps out any previously running listener, and spawns the `axum` server.
    pub fn start(
        &self,
        port: u16,
        analytics: Option<Arc<AnalyticsStore>>,
        app: Option<AppHandle>,
    ) -> Result<(), String> {
        self.start_with_timeout(port, analytics, app, DEFAULT_TTFB_TIMEOUT)
    }

    pub fn start_with_timeout(
        &self,
        port: u16,
        analytics: Option<Arc<AnalyticsStore>>,
        app: Option<AppHandle>,
        ttfb_timeout: Duration,
    ) -> Result<(), String> {
        let addr = SocketAddr::from(([127, 0, 0, 1], port));
        let std_listener = match std::net::TcpListener::bind(addr) {
            Ok(l) => l,
            Err(err) => {
                let msg = if err.kind() == std::io::ErrorKind::AddrInUse {
                    format!("AddrInUse: proxy port {port} is already in use")
                } else {
                    format!("failed to bind proxy on 127.0.0.1:{port}: {err}")
                };
                self.update_status(
                    ProxyStatus {
                        state: ProxyLifecycleState::Error,
                        port,
                        error: Some(msg.clone()),
                    },
                    app.as_ref(),
                );
                return Err(msg);
            }
        };

        let bound_port = std_listener
            .local_addr()
            .map(|a| a.port())
            .unwrap_or(port);

        std_listener
            .set_nonblocking(true)
            .map_err(|e| format!("failed to set nonblocking listener: {e}"))?;

        let client = reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(DEFAULT_CONNECT_TIMEOUT)
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|e| format!("failed to build HTTP client: {e}"))?;

        let router_state = ProxyRouterState {
            upstream_port: Arc::clone(&self.upstream_port),
            client,
            analytics,
            ttfb_timeout,
        };

        let router = build_router(router_state);
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        let server_fut = async move {
            let listener = match tokio::net::TcpListener::from_std(std_listener) {
                Ok(l) => l,
                Err(err) => {
                    eprintln!("[proxy] failed to adopt tokio listener: {err}");
                    return;
                }
            };
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;
        };
        let join = match tokio::runtime::Handle::try_current() {
            Ok(handle) => ProxyJoin::Tokio(handle.spawn(server_fut)),
            Err(_) => ProxyJoin::Tauri(tauri::async_runtime::spawn(server_fut)),
        };

        let previous = {
            let mut guard = self.running.lock().expect("proxy running lock poisoned");
            guard.replace(RunningProxy {
                port: bound_port,
                shutdown_tx: Some(shutdown_tx),
                join,
            })
        };

        if let Some(mut prev) = previous {
            if let Some(tx) = prev.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }

        self.update_status(
            ProxyStatus {
                state: ProxyLifecycleState::Running,
                port: bound_port,
                error: None,
            },
            app.as_ref(),
        );
        Ok(())
    }

    pub fn shutdown(&self) {
        let running = self
            .running
            .lock()
            .expect("proxy running lock poisoned")
            .take();
        if let Some(mut r) = running {
            if let Some(tx) = r.shutdown_tx.take() {
                let _ = tx.send(());
            }
            r.join.abort();
            self.update_status(
                ProxyStatus {
                    state: ProxyLifecycleState::Stopped,
                    port: r.port,
                    error: None,
                },
                None,
            );
        }
    }
}

fn build_router(state: ProxyRouterState) -> Router {
    Router::new()
        .route("/v1/models", get(handle_models))
        .route("/v1/chat/completions", post(handle_chat))
        .route("/v1/embeddings", post(handle_embeddings))
        .fallback(handle_fallback)
        .layer(CorsLayer::permissive())
        .with_state(state)
}

async fn handle_models(state: AxumState<ProxyRouterState>, req: Request) -> Response {
    proxy_request(state.0, "/v1/models", req).await
}

async fn handle_chat(state: AxumState<ProxyRouterState>, req: Request) -> Response {
    proxy_request(state.0, "/v1/chat/completions", req).await
}

async fn handle_embeddings(state: AxumState<ProxyRouterState>, req: Request) -> Response {
    proxy_request(state.0, "/v1/embeddings", req).await
}

async fn handle_fallback(state: AxumState<ProxyRouterState>, req: Request) -> Response {
    let path = req.uri().path().to_string();
    if path == "/v1" || path.starts_with("/v1/") {
        proxy_request(state.0, &path, req).await
    } else {
        openai_error_response(
            StatusCode::NOT_FOUND,
            &format!("Unknown endpoint `{path}`. Only `/v1/*` routes are proxied."),
            "invalid_request_error",
            "not_found",
        )
    }
}

fn is_allowed_host(headers: &HeaderMap) -> bool {
    let Some(raw) = headers.get(axum::http::header::HOST) else {
        return true;
    };
    let Ok(host_str) = raw.to_str() else {
        return false;
    };
    let host_only = if host_str.starts_with('[') {
        host_str
            .split(']')
            .next()
            .map(|s| s.trim_start_matches('['))
            .unwrap_or("")
    } else {
        host_str.split(':').next().unwrap_or("")
    };
    matches!(
        host_only.to_ascii_lowercase().as_str(),
        "127.0.0.1" | "localhost" | "::1"
    )
}

fn is_hop_by_hop(name: &HeaderName) -> bool {
    let lower = name.as_str().to_ascii_lowercase();
    HOP_BY_HOP_HEADERS.contains(&lower.as_str())
}

fn openai_error_response(status: StatusCode, message: &str, err_type: &str, code: &str) -> Response {
    let body = json!({
        "error": {
            "message": message,
            "type": err_type,
            "code": code
        }
    });
    (status, axum::Json(body)).into_response()
}

fn extract_usage_from_value(val: &serde_json::Value) -> Option<(i64, i64, i64)> {
    let usage = val.get("usage")?;
    if usage.is_null() {
        return None;
    }
    let prompt = usage
        .get("prompt_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let completion = usage
        .get("completion_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let total = usage
        .get("total_tokens")
        .and_then(|v| v.as_i64())
        .unwrap_or(prompt + completion);
    Some((prompt, completion, total))
}

fn has_content_delta(val: &serde_json::Value) -> bool {
    let Some(choices) = val.get("choices").and_then(|c| c.as_array()) else {
        return false;
    };
    for choice in choices {
        if let Some(delta) = choice.get("delta") {
            if delta
                .get("content")
                .and_then(|c| c.as_str())
                .is_some_and(|s| !s.is_empty())
            {
                return true;
            }
            if delta
                .get("reasoning_content")
                .and_then(|c| c.as_str())
                .is_some_and(|s| !s.is_empty())
            {
                return true;
            }
            if delta
                .get("tool_calls")
                .and_then(|c| c.as_array())
                .is_some_and(|a| !a.is_empty())
            {
                return true;
            }
        }
        if choice
            .get("text")
            .and_then(|c| c.as_str())
            .is_some_and(|s| !s.is_empty())
        {
            return true;
        }
    }
    false
}

fn inject_include_usage_if_absent(val: &mut serde_json::Value) -> bool {
    let Some(obj) = val.as_object_mut() else {
        return false;
    };
    match obj.get_mut("stream_options") {
        Some(serde_json::Value::Object(opts)) => {
            if !opts.contains_key("include_usage") {
                opts.insert("include_usage".to_string(), serde_json::Value::Bool(true));
                return true;
            }
            false
        }
        Some(serde_json::Value::Null) | None => {
            obj.insert(
                "stream_options".to_string(),
                json!({ "include_usage": true }),
            );
            true
        }
        _ => false,
    }
}

struct TelemetryGuard {
    analytics: Option<Arc<AnalyticsStore>>,
    started_at: Instant,
    timestamp: chrono::DateTime<Utc>,
    endpoint: String,
    model: Option<String>,
    client_type: String,
    is_streaming: bool,
    status_code: Option<i32>,
    ttft_ms: Option<f64>,
    prompt_tokens: i64,
    completion_tokens: i64,
    total_tokens: i64,
    error_message: Option<String>,
    sent: bool,
}

impl TelemetryGuard {
    fn new(
        analytics: Option<Arc<AnalyticsStore>>,
        endpoint: String,
        model: Option<String>,
        client_type: String,
        is_streaming: bool,
    ) -> Self {
        Self {
            analytics,
            started_at: Instant::now(),
            timestamp: Utc::now(),
            endpoint,
            model,
            client_type,
            is_streaming,
            status_code: None,
            ttft_ms: None,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0,
            error_message: None,
            sent: false,
        }
    }

    fn finish(&mut self, status_code: i32, error_message: Option<String>) {
        if self.sent {
            return;
        }
        self.sent = true;
        let Some(store) = self.analytics.as_ref() else {
            return;
        };
        store.record(RequestTelemetry {
            id: uuid::Uuid::new_v4().to_string(),
            timestamp: self.timestamp,
            endpoint: self.endpoint.clone(),
            model: self.model.clone(),
            status_code,
            latency_ms: self.started_at.elapsed().as_secs_f64() * 1000.0,
            ttft_ms: self.ttft_ms,
            prompt_tokens: self.prompt_tokens,
            completion_tokens: self.completion_tokens,
            total_tokens: self.total_tokens,
            is_streaming: self.is_streaming,
            client_type: self.client_type.clone(),
            error_message,
        });
    }
}

impl Drop for TelemetryGuard {
    fn drop(&mut self) {
        if !self.sent {
            let status = self.status_code.unwrap_or(499);
            let err = self.error_message.take();
            self.finish(status, err);
        }
    }
}

type UpstreamByteStream = Pin<Box<dyn Stream<Item = Result<Bytes, reqwest::Error>> + Send>>;

struct TeeStream {
    inner: UpstreamByteStream,
    guard: TelemetryGuard,
    upstream_status: i32,
    is_sse: bool,
    expected_content_length: Option<u64>,
    bytes_forwarded: u64,
    non_sse_buf: BytesMut,
    non_sse_truncated: bool,
    sse_line_buf: Vec<u8>,
}

impl TeeStream {
    fn new(
        inner: UpstreamByteStream,
        guard: TelemetryGuard,
        upstream_status: i32,
        is_sse: bool,
        expected_content_length: Option<u64>,
    ) -> Self {
        Self {
            inner,
            guard,
            upstream_status,
            is_sse,
            expected_content_length,
            bytes_forwarded: 0,
            non_sse_buf: BytesMut::new(),
            non_sse_truncated: false,
            sse_line_buf: Vec::new(),
        }
    }

    fn process_sse_line(&mut self, line_bytes: &[u8]) {
        let Ok(line) = std::str::from_utf8(line_bytes) else {
            return;
        };
        let trimmed = line.trim_end_matches('\r').trim_start();
        let Some(payload) = trimmed.strip_prefix("data:") else {
            return;
        };
        let payload = payload.trim();
        if payload.is_empty() || payload == "[DONE]" {
            return;
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(payload) else {
            return;
        };
        if self.guard.ttft_ms.is_none() && has_content_delta(&val) {
            self.guard.ttft_ms = Some(self.guard.started_at.elapsed().as_secs_f64() * 1000.0);
        }
        if let Some((p, c, t)) = extract_usage_from_value(&val) {
            self.guard.prompt_tokens = p;
            self.guard.completion_tokens = c;
            self.guard.total_tokens = t;
        }
    }

    fn feed_sse_chunk(&mut self, chunk: &[u8]) {
        if self.sse_line_buf.len() + chunk.len() > MAX_SSE_LINE_BUFFER {
            self.sse_line_buf.clear();
        }
        self.sse_line_buf.extend_from_slice(chunk);

        let mut start = 0;
        while let Some(rel_pos) = self.sse_line_buf[start..].iter().position(|&b| b == b'\n') {
            let end = start + rel_pos;
            let line = self.sse_line_buf[start..end].to_vec();
            self.process_sse_line(&line);
            start = end + 1;
        }
        if start > 0 {
            self.sse_line_buf.drain(..start);
        }
    }

    fn finalize_stream(&mut self, status: i32, error_message: Option<String>) {
        if self.is_sse {
            if !self.sse_line_buf.is_empty() {
                let remaining = std::mem::take(&mut self.sse_line_buf);
                self.process_sse_line(&remaining);
            }
        } else if !self.non_sse_truncated && !self.non_sse_buf.is_empty() {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&self.non_sse_buf) {
                if let Some((p, c, t)) = extract_usage_from_value(&val) {
                    self.guard.prompt_tokens = p;
                    self.guard.completion_tokens = c;
                    self.guard.total_tokens = t;
                }
            }
        }
        self.guard.finish(status, error_message);
    }
}

impl Drop for TeeStream {
    fn drop(&mut self) {
        if !self.guard.sent {
            let completed_by_length = !self.is_sse
                && self
                    .expected_content_length
                    .is_some_and(|len| self.bytes_forwarded >= len);
            if completed_by_length {
                let status = self.upstream_status;
                self.finalize_stream(status, None);
            } else {
                self.guard.finish(499, None);
            }
        }
    }
}

impl Stream for TeeStream {
    type Item = Result<Bytes, std::io::Error>;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Self::Item>> {
        match self.inner.as_mut().poll_next(cx) {
            Poll::Pending => Poll::Pending,
            Poll::Ready(Some(Ok(chunk))) => {
                self.bytes_forwarded = self.bytes_forwarded.saturating_add(chunk.len() as u64);
                if self.is_sse {
                    self.feed_sse_chunk(&chunk);
                } else if !self.non_sse_truncated {
                    let remaining = MAX_NON_SSE_BODY_CAPTURE.saturating_sub(self.non_sse_buf.len());
                    if chunk.len() <= remaining {
                        self.non_sse_buf.put_slice(&chunk);
                    } else {
                        self.non_sse_truncated = true;
                        self.non_sse_buf.clear();
                    }
                }
                Poll::Ready(Some(Ok(chunk)))
            }
            Poll::Ready(Some(Err(err))) => {
                let msg = err.to_string();
                self.guard.finish(502, Some(msg.clone()));
                Poll::Ready(Some(Err(std::io::Error::other(msg))))
            }
            Poll::Ready(None) => {
                let status = self.upstream_status;
                self.finalize_stream(status, None);
                Poll::Ready(None)
            }
        }
    }
}

async fn proxy_request(state: ProxyRouterState, endpoint: &str, req: Request) -> Response {
    if !is_allowed_host(req.headers()) {
        return openai_error_response(
            StatusCode::FORBIDDEN,
            "Invalid Host header; only loopback hosts are accepted.",
            "invalid_request_error",
            "invalid_host",
        );
    }

    let (parts, body) = req.into_parts();
    let client_type = parts
        .headers
        .get("x-berkelium-client")
        .and_then(|v| v.to_str().ok())
        .filter(|v| *v == "internal")
        .map(|_| "internal".to_string())
        .unwrap_or_else(|| "external".to_string());

    let mut model: Option<String> = None;
    let mut is_streaming = false;
    let mut body_rewritten = false;

    let req_body = if endpoint == "/v1/chat/completions" || endpoint == "/v1/embeddings" {
        match axum::body::to_bytes(body, MAX_CHAT_INSPECT_BYTES).await {
            Ok(bytes) => {
                if let Ok(mut val) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    model = val
                        .get("model")
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    if endpoint == "/v1/chat/completions" {
                        is_streaming = val
                            .get("stream")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false);
                        if is_streaming && inject_include_usage_if_absent(&mut val) {
                            if let Ok(encoded) = serde_json::to_vec(&val) {
                                body_rewritten = true;
                                reqwest::Body::from(encoded)
                            } else {
                                reqwest::Body::from(bytes)
                            }
                        } else {
                            reqwest::Body::from(bytes)
                        }
                    } else {
                        reqwest::Body::from(bytes)
                    }
                } else {
                    reqwest::Body::from(bytes)
                }
            }
            Err(_) => {
                return openai_error_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Request body exceeded 32 MB proxy inspection limit.",
                    "invalid_request_error",
                    "payload_too_large",
                );
            }
        }
    } else {
        reqwest::Body::wrap_stream(body.into_data_stream())
    };

    let mut guard = TelemetryGuard::new(
        state.analytics.clone(),
        endpoint.to_string(),
        model,
        client_type,
        is_streaming,
    );

    let upstream_port = state.upstream_port.load(Ordering::Acquire);
    let path_and_query = parts
        .uri
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or(parts.uri.path());
    let target_url = format!("http://127.0.0.1:{upstream_port}{path_and_query}");

    let method = reqwest::Method::from_bytes(parts.method.as_str().as_bytes())
        .unwrap_or(reqwest::Method::GET);

    let mut req_builder = state.client.request(method, &target_url);
    for (name, value) in parts.headers.iter() {
        if is_hop_by_hop(name)
            || name.as_str().eq_ignore_ascii_case("x-berkelium-client")
            || (body_rewritten && name == axum::http::header::CONTENT_LENGTH)
        {
            continue;
        }
        if let (Ok(r_name), Ok(r_val)) = (
            reqwest::header::HeaderName::from_bytes(name.as_str().as_bytes()),
            reqwest::header::HeaderValue::from_bytes(value.as_bytes()),
        ) {
            req_builder = req_builder.header(r_name, r_val);
        }
    }

    req_builder = req_builder.body(req_body);

    let upstream_resp = match tokio::time::timeout(state.ttfb_timeout, req_builder.send()).await {
        Ok(Ok(resp)) => resp,
        Ok(Err(err)) => {
            let msg = format!("Upstream engine unreachable: {err}");
            guard.finish(StatusCode::BAD_GATEWAY.as_u16() as i32, Some(msg.clone()));
            return openai_error_response(
                StatusCode::BAD_GATEWAY,
                &msg,
                "proxy_error",
                "bad_gateway",
            );
        }
        Err(_) => {
            let msg = "Upstream engine timed out waiting for response headers.".to_string();
            guard.finish(StatusCode::GATEWAY_TIMEOUT.as_u16() as i32, Some(msg.clone()));
            return openai_error_response(
                StatusCode::GATEWAY_TIMEOUT,
                &msg,
                "proxy_error",
                "gateway_timeout",
            );
        }
    };

    let status = StatusCode::from_u16(upstream_resp.status().as_u16())
        .unwrap_or(StatusCode::BAD_GATEWAY);
    let mut resp_headers = HeaderMap::new();
    for (name, value) in upstream_resp.headers().iter() {
        if HOP_BY_HOP_HEADERS.contains(&name.as_str().to_ascii_lowercase().as_str()) {
            continue;
        }
        if let (Ok(a_name), Ok(a_val)) = (
            HeaderName::from_bytes(name.as_str().as_bytes()),
            HeaderValue::from_bytes(value.as_bytes()),
        ) {
            resp_headers.append(a_name, a_val);
        }
    }

    let is_sse = resp_headers
        .get(axum::http::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|ct| ct.to_ascii_lowercase().contains("text/event-stream"));
    let expected_content_length = upstream_resp.content_length();
    let stream: UpstreamByteStream = Box::pin(upstream_resp.bytes_stream());
    let tee = TeeStream::new(
        stream,
        guard,
        status.as_u16() as i32,
        is_sse,
        expected_content_length,
    );
    let mut response = Response::new(Body::from_stream(tee));
    *response.status_mut() = status;
    *response.headers_mut() = resp_headers;
    response
}

#[tauri::command]
pub fn get_proxy_status(state: State<'_, AppState>) -> ProxyStatus {
    state.proxy.status()
}

#[tauri::command]
pub async fn restart_proxy(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ProxyStatus, String> {
    let (proxy_port, internal_port) = {
        let cfg = state
            .active_config
            .lock()
            .expect("active config lock poisoned");
        (cfg.proxy_port, cfg.internal_serve_port)
    };
    state.proxy.set_upstream_port(internal_port);
    let analytics = state
        .analytics
        .lock()
        .expect("analytics lock poisoned")
        .clone();
    state.proxy.start(proxy_port, analytics, Some(app))?;
    Ok(state.proxy.status())
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::Query;
    use axum::http::Method;
    use std::collections::HashMap;

    async fn spawn_stub_upstream(router: Router) -> (u16, JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (port, handle)
    }

    #[tokio::test]
    async fn forwards_v1_routes_and_rejects_non_v1_and_bad_host() {
        let stub = Router::new()
            .route(
                "/v1/models",
                get(|| async {
                    (
                        StatusCode::OK,
                        axum::Json(json!({ "object": "list", "data": [{ "id": "gemma-3" }] })),
                    )
                }),
            )
            .route(
                "/v1/chat/completions",
                post(|headers: HeaderMap, body: String| async move {
                    assert!(
                        headers.get("x-berkelium-client").is_none(),
                        "private client header must be stripped"
                    );
                    (StatusCode::OK, body)
                }),
            )
            .route(
                "/v1/embeddings",
                post(|body: String| async move { (StatusCode::OK, body) }),
            )
            .route(
                "/v1/custom/echo",
                post(|Query(q): Query<HashMap<String, String>>, body: String| async move {
                    axum::Json(json!({ "foo": q.get("foo"), "body": body }))
                }),
            );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let controller = ProxyController::new(upstream_port);
        controller.start(0, None, None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        // GET /v1/models
        let models_resp = client
            .get(format!("http://127.0.0.1:{proxy_port}/v1/models"))
            .send()
            .await
            .unwrap();
        assert_eq!(models_resp.status(), StatusCode::OK);
        let models_json: serde_json::Value = models_resp.json().await.unwrap();
        assert_eq!(models_json["data"][0]["id"], "gemma-3");

        // POST /v1/chat/completions (also verifies x-berkelium-client is stripped)
        let chat_body = r#"{"model":"gemma-3","messages":[{"role":"user","content":"hi"}]}"#;
        let chat_resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .header("x-berkelium-client", "internal")
            .header("content-type", "application/json")
            .body(chat_body)
            .send()
            .await
            .unwrap();
        assert_eq!(chat_resp.status(), StatusCode::OK);
        assert_eq!(chat_resp.text().await.unwrap(), chat_body);

        // POST /v1/embeddings
        let emb_body = r#"{"model":"embeddinggemma","input":"hello"}"#;
        let emb_resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/embeddings"))
            .body(emb_body)
            .send()
            .await
            .unwrap();
        assert_eq!(emb_resp.status(), StatusCode::OK);
        assert_eq!(emb_resp.text().await.unwrap(), emb_body);

        // Arbitrary /v1/* passthrough with query
        let custom_resp = client
            .post(format!(
                "http://127.0.0.1:{proxy_port}/v1/custom/echo?foo=bar"
            ))
            .body("payload")
            .send()
            .await
            .unwrap();
        assert_eq!(custom_resp.status(), StatusCode::OK);
        let custom_json: serde_json::Value = custom_resp.json().await.unwrap();
        assert_eq!(custom_json["foo"], "bar");
        assert_eq!(custom_json["body"], "payload");

        // Non-/v1 returns 404
        let non_v1 = client
            .get(format!("http://127.0.0.1:{proxy_port}/health"))
            .send()
            .await
            .unwrap();
        assert_eq!(non_v1.status(), StatusCode::NOT_FOUND);

        // CORS preflight
        let preflight = client
            .request(
                Method::OPTIONS,
                format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"),
            )
            .header("Origin", "http://localhost:1420")
            .header("Access-Control-Request-Method", "POST")
            .send()
            .await
            .unwrap();
        assert_eq!(
            preflight
                .headers()
                .get("access-control-allow-origin")
                .and_then(|v| v.to_str().ok()),
            Some("*")
        );

        // Bad Host header rejected (DNS-rebinding guard)
        let bad_host = client
            .get(format!("http://127.0.0.1:{proxy_port}/v1/models"))
            .header("Host", "evil.example.com:9379")
            .send()
            .await
            .unwrap();
        assert_eq!(bad_host.status(), StatusCode::FORBIDDEN);

        controller.shutdown();
        upstream_handle.abort();
    }

    #[tokio::test]
    async fn returns_openai_502_when_upstream_is_down() {
        // Reserve an unused port and drop the listener so upstream is guaranteed closed.
        let closed_listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let closed_port = closed_listener.local_addr().unwrap().port();
        drop(closed_listener);

        let controller = ProxyController::new(closed_port);
        controller.start(0, None, None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let err_502 = client
            .get(format!("http://127.0.0.1:{proxy_port}/v1/models"))
            .send()
            .await
            .unwrap();
        let status_502 = err_502.status();
        let text_502 = err_502.text().await.unwrap();
        assert_eq!(status_502, StatusCode::BAD_GATEWAY, "body: {text_502}");
        let body_502: serde_json::Value = serde_json::from_str(&text_502).unwrap();
        assert_eq!(body_502["error"]["code"], "bad_gateway");

        controller.shutdown();
    }

    #[tokio::test]
    async fn returns_openai_504_on_ttfb_timeout() {
        let slow_stub = Router::new().route(
            "/v1/models",
            get(|| async {
                tokio::time::sleep(Duration::from_millis(400)).await;
                StatusCode::OK
            }),
        );
        let (slow_port, slow_handle) = spawn_stub_upstream(slow_stub).await;

        let controller = ProxyController::new(slow_port);
        controller
            .start_with_timeout(0, None, None, Duration::from_millis(150))
            .unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let err_504 = client
            .get(format!("http://127.0.0.1:{proxy_port}/v1/models"))
            .send()
            .await
            .unwrap();
        assert_eq!(err_504.status(), StatusCode::GATEWAY_TIMEOUT);
        let body_504: serde_json::Value = err_504.json().await.unwrap();
        assert_eq!(body_504["error"]["code"], "gateway_timeout");

        controller.shutdown();
        slow_handle.abort();
    }

    #[tokio::test]
    async fn records_non_streaming_usage_errors_mixed_batch_and_metadata_only() {
        let stub = Router::new()
            .route(
                "/v1/chat/completions",
                post(|| async {
                    (
                        StatusCode::OK,
                        axum::Json(json!({
                            "id": "chat-1",
                            "usage": {
                                "prompt_tokens": 11,
                                "completion_tokens": 7,
                                "total_tokens": 18
                            }
                        })),
                    )
                }),
            )
            .route(
                "/v1/embeddings",
                post(|| async { (StatusCode::BAD_REQUEST, "bad input") }),
            );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("analytics.duckdb");
        let store = Arc::new(AnalyticsStore::open(&db_path).unwrap());

        let controller = ProxyController::new(upstream_port);
        controller.start(0, Some(Arc::clone(&store)), None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        // 1. Internal chat completion with secret prompt & auth header
        let resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .header("x-berkelium-client", "internal")
            .header("authorization", "Bearer SECRET_TOKEN_MARKER_888")
            .json(&json!({
                "model": "gemma-3-4b",
                "messages": [{ "role": "user", "content": "SECRET_PROMPT_MARKER_999" }]
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let _ = resp.bytes().await.unwrap();

        // 2. 100 mixed requests (50 OK chat, 50 400 embeddings) -> total 101 rows (SC-003)
        for i in 0..100 {
            if i % 2 == 0 {
                let r = client
                    .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
                    .json(&json!({ "model": "gemma-3-4b", "messages": [] }))
                    .send()
                    .await
                    .unwrap();
                let _ = r.bytes().await.unwrap();
            } else {
                let r = client
                    .post(format!("http://127.0.0.1:{proxy_port}/v1/embeddings"))
                    .json(&json!({ "model": "embeddinggemma", "input": "x" }))
                    .send()
                    .await
                    .unwrap();
                let _ = r.bytes().await.unwrap();
            }
        }

        assert!(store.flush(Duration::from_secs(3)));

        {
            let conn = store.read_connection().lock().unwrap();
            let total_rows: i64 = conn
                .query_row("SELECT COUNT(*) FROM request_telemetry", [], |r| r.get(0))
                .unwrap();
            assert_eq!(total_rows, 101);

            let (p, c, t, client_type, is_streaming): (i64, i64, i64, String, bool) = conn
                .query_row(
                    "SELECT prompt_tokens, completion_tokens, total_tokens, client_type, is_streaming
                     FROM request_telemetry WHERE client_type = 'internal' LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                )
                .unwrap();
            assert_eq!((p, c, t), (11, 7, 18));
            assert_eq!(client_type, "internal");
            assert!(!is_streaming);

            let err_rows: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM request_telemetry WHERE status_code = 400",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(err_rows, 50);
        }

        controller.shutdown();
        upstream_handle.abort();
        for _ in 0..50 {
            if Arc::strong_count(&store) == 1 {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        store.shutdown(Duration::from_secs(2));
        drop(store);

        // Metadata-only check: neither prompt nor auth header appears in the DuckDB file
        let db_bytes = std::fs::read(&db_path).unwrap();
        let db_lossy = String::from_utf8_lossy(&db_bytes);
        assert!(!db_lossy.contains("SECRET_PROMPT_MARKER_999"));
        assert!(!db_lossy.contains("SECRET_TOKEN_MARKER_888"));
    }

    #[tokio::test]
    async fn streams_sse_with_ttft_split_lines_usage_and_include_usage_injection() {
        use futures_util::StreamExt;

        let seen_include_usage = Arc::new(Mutex::new(Vec::<Option<bool>>::new()));
        let seen_clone = Arc::clone(&seen_include_usage);

        let stub = Router::new().route(
            "/v1/chat/completions",
            post(move |body: String| {
                let seen = Arc::clone(&seen_clone);
                async move {
                    let parsed: serde_json::Value = serde_json::from_str(&body).unwrap();
                    let inc = parsed
                        .get("stream_options")
                        .and_then(|o| o.get("include_usage"))
                        .and_then(|v| v.as_bool());
                    seen.lock().unwrap().push(inc);

                    let emit_usage = inc.unwrap_or(false);
                    let s = futures_util::stream::unfold(0usize, move |step| async move {
                        match step {
                            0 => {
                                // Role delta (no content yet)
                                let b = Bytes::from_static(
                                    b"data: {\"choices\":[{\"delta\":{\"role\":\"assistant\"}}]}\n\n",
                                );
                                Some((Ok::<Bytes, std::io::Error>(b), 1))
                            }
                            1 => {
                                tokio::time::sleep(Duration::from_millis(60)).await;
                                // First content delta split across two chunks!
                                let b = Bytes::from_static(
                                    b"data: {\"choices\":[{\"delta\":{\"con",
                                );
                                Some((Ok(b), 2))
                            }
                            2 => {
                                let b = Bytes::from_static(b"tent\":\"Hello\"}}]}\n\n");
                                Some((Ok(b), 3))
                            }
                            3 => {
                                tokio::time::sleep(Duration::from_millis(80)).await;
                                if emit_usage {
                                    let b = Bytes::from_static(
                                        b"data: {\"choices\":[],\"usage\":{\"prompt_tokens\":14,\"completion_tokens\":5,\"total_tokens\":19}}\n\ndata: [DONE]\n\n",
                                    );
                                    Some((Ok(b), 4))
                                } else {
                                    let b = Bytes::from_static(b"data: [DONE]\n\n");
                                    Some((Ok(b), 4))
                                }
                            }
                            _ => None,
                        }
                    });

                    (
                        StatusCode::OK,
                        [(
                            axum::http::header::CONTENT_TYPE,
                            "text/event-stream; charset=utf-8",
                        )],
                        Body::from_stream(s),
                    )
                }
            }),
        );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let store = Arc::new(AnalyticsStore::open_in_memory().unwrap());
        let controller = ProxyController::new(upstream_port);
        controller.start(0, Some(Arc::clone(&store)), None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        // 1. Omitted stream_options -> injected include_usage: true; verify immediate chunking
        let start = Instant::now();
        let resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .json(&json!({ "model": "gemma-3", "stream": true, "messages": [] }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let mut stream = resp.bytes_stream();
        let first_chunk = stream.next().await.unwrap().unwrap();
        assert!(!first_chunk.is_empty());
        let first_elapsed = start.elapsed();
        assert!(
            first_elapsed < Duration::from_millis(120),
            "first chunk should stream immediately without waiting for full body (elapsed={first_elapsed:?})"
        );
        while let Some(item) = stream.next().await {
            let _ = item.unwrap();
        }

        // 2. Explicit stream_options.include_usage = false -> preserved, tokens stay 0
        let resp2 = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .json(&json!({
                "model": "gemma-3",
                "stream": true,
                "stream_options": { "include_usage": false },
                "messages": []
            }))
            .send()
            .await
            .unwrap();
        let _ = resp2.bytes().await.unwrap();

        assert_eq!(*seen_include_usage.lock().unwrap(), vec![Some(true), Some(false)]);
        assert!(store.flush(Duration::from_secs(2)));

        {
            let conn = store.read_connection().lock().unwrap();
            let mut stmt = conn
                .prepare(
                    "SELECT is_streaming, ttft_ms, prompt_tokens, completion_tokens, total_tokens
                     FROM request_telemetry ORDER BY timestamp ASC",
                )
                .unwrap();
            let rows: Vec<(bool, Option<f64>, i64, i64, i64)> = stmt
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .collect();
            assert_eq!(rows.len(), 2);
            assert!(rows[0].0);
            assert!(rows[0].1.is_some_and(|ttft| ttft >= 40.0));
            assert_eq!((rows[0].2, rows[0].3, rows[0].4), (14, 5, 19));

            assert!(rows[1].0);
            assert_eq!((rows[1].2, rows[1].3, rows[1].4), (0, 0, 0));
        }

        controller.shutdown();
        upstream_handle.abort();
        store.shutdown(Duration::from_secs(2));
    }

    #[tokio::test]
    async fn records_499_when_client_drops_stream_mid_flight() {
        use futures_util::StreamExt;

        let stub = Router::new().route(
            "/v1/chat/completions",
            post(|| async {
                let s = futures_util::stream::unfold(0usize, |step| async move {
                    match step {
                        0 => Some((
                            Ok::<Bytes, std::io::Error>(Bytes::from_static(
                                b"data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\n",
                            )),
                            1,
                        )),
                        1 => {
                            tokio::time::sleep(Duration::from_secs(5)).await;
                            Some((Ok(Bytes::from_static(b"data: [DONE]\n\n")), 2))
                        }
                        _ => None,
                    }
                });
                (
                    StatusCode::OK,
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    Body::from_stream(s),
                )
            }),
        );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let store = Arc::new(AnalyticsStore::open_in_memory().unwrap());
        let controller = ProxyController::new(upstream_port);
        controller.start(0, Some(Arc::clone(&store)), None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .json(&json!({ "model": "gemma-3", "stream": true, "messages": [] }))
            .send()
            .await
            .unwrap();
        let mut stream = resp.bytes_stream();
        let _ = stream.next().await.unwrap().unwrap();
        // Drop client stream mid-flight!
        drop(stream);

        // Give hyper a moment to detect the closed socket and drop TeeStream.
        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(store.flush(Duration::from_secs(2)));

        {
            let conn = store.read_connection().lock().unwrap();
            let (status, latency): (i32, f64) = conn
                .query_row(
                    "SELECT status_code, latency_ms FROM request_telemetry LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .unwrap();
            assert_eq!(status, 499);
            assert!(latency > 0.0);
        }

        controller.shutdown();
        upstream_handle.abort();
        store.shutdown(Duration::from_secs(2));
    }

    #[tokio::test]
    async fn reports_addr_in_use_and_recovers_on_free_port() {
        let occupant = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let occupied_port = occupant.local_addr().unwrap().port();

        let controller = ProxyController::new(19379);
        let err = controller.start(occupied_port, None, None).unwrap_err();
        assert!(err.contains("AddrInUse"));

        let status = controller.status();
        assert_eq!(status.state, ProxyLifecycleState::Error);
        assert_eq!(status.port, occupied_port);
        assert!(status.error.as_deref().is_some_and(|e| e.contains("AddrInUse")));

        controller.start(0, None, None).unwrap();
        assert_eq!(controller.status().state, ProxyLifecycleState::Running);
        controller.shutdown();
    }

    #[tokio::test]
    async fn cors_preflight_and_internal_streaming_abort_records_499() {
        use futures_util::StreamExt;

        let stub = Router::new().route(
            "/v1/chat/completions",
            post(|| async {
                let s = futures_util::stream::unfold(0usize, |step| async move {
                    match step {
                        0 => Some((
                            Ok::<Bytes, std::io::Error>(Bytes::from_static(
                                b"data: {\"choices\":[{\"delta\":{\"content\":\"hi\"}}]}\n\n",
                            )),
                            1,
                        )),
                        1 => {
                            tokio::time::sleep(Duration::from_secs(5)).await;
                            Some((Ok(Bytes::from_static(b"data: [DONE]\n\n")), 2))
                        }
                        _ => None,
                    }
                });
                (
                    StatusCode::OK,
                    [(axum::http::header::CONTENT_TYPE, "text/event-stream")],
                    Body::from_stream(s),
                )
            }),
        );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let store = Arc::new(AnalyticsStore::open_in_memory().unwrap());
        let controller = ProxyController::new(upstream_port);
        controller.start(0, Some(Arc::clone(&store)), None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let preflight = client
            .request(
                reqwest::Method::OPTIONS,
                format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"),
            )
            .header("Origin", "http://localhost:1420")
            .header("Access-Control-Request-Method", "POST")
            .header(
                "Access-Control-Request-Headers",
                "content-type, x-berkelium-client",
            )
            .send()
            .await
            .unwrap();
        assert!(preflight.status().is_success());

        let resp = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/chat/completions"))
            .header("X-Berkelium-Client", "internal")
            .json(&json!({ "model": "gemma-4", "stream": true, "messages": [] }))
            .send()
            .await
            .unwrap();
        let mut stream = resp.bytes_stream();
        let _ = stream.next().await.unwrap().unwrap();
        drop(stream);

        tokio::time::sleep(Duration::from_millis(100)).await;
        assert!(store.flush(Duration::from_secs(2)));

        {
            let conn = store.read_connection().lock().unwrap();
            let (status, is_streaming, client_type): (i32, bool, String) = conn
                .query_row(
                    "SELECT status_code, is_streaming, client_type FROM request_telemetry LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .unwrap();
            assert_eq!(status, 499);
            assert!(is_streaming);
            assert_eq!(client_type, "internal");
        }

        controller.shutdown();
        upstream_handle.abort();
        store.shutdown(Duration::from_secs(2));
    }

    #[tokio::test]
    async fn records_internal_embeddings_telemetry_and_usage() {
        use axum::extract::Request as AxumRequest;

        let stub = Router::new().route(
            "/v1/embeddings",
            post(|req: AxumRequest| async move {
                let has_internal_header = req.headers().get("x-berkelium-client").is_some();
                assert!(
                    !has_internal_header,
                    "X-Berkelium-Client must be stripped before forwarding upstream"
                );
                let body_bytes = axum::body::to_bytes(req.into_body(), 1024 * 64)
                    .await
                    .unwrap();
                let payload: serde_json::Value = serde_json::from_slice(&body_bytes).unwrap();
                let include_usage = payload
                    .get("input")
                    .and_then(|v| v.as_array())
                    .map(|arr| arr.len() > 1)
                    .unwrap_or(false);

                if include_usage {
                    (
                        StatusCode::OK,
                        axum::Json(json!({
                            "object": "list",
                            "data": [
                                { "object": "embedding", "embedding": [0.1, 0.2], "index": 0 },
                                { "object": "embedding", "embedding": [0.3, 0.4], "index": 1 }
                            ],
                            "model": "embeddinggemma-2-740m",
                            "usage": {
                                "prompt_tokens": 11,
                                "total_tokens": 11
                            }
                        })),
                    )
                } else {
                    (
                        StatusCode::OK,
                        axum::Json(json!({
                            "object": "list",
                            "data": [
                                { "object": "embedding", "embedding": [0.5, 0.6], "index": 0 }
                            ],
                            "model": "embeddinggemma-2-740m"
                        })),
                    )
                }
            }),
        );

        let (upstream_port, upstream_handle) = spawn_stub_upstream(stub).await;
        let store = Arc::new(AnalyticsStore::open_in_memory().unwrap());
        let controller = ProxyController::new(upstream_port);
        controller.start(0, Some(Arc::clone(&store)), None).unwrap();
        let proxy_port = controller.status().port;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();

        let resp_with_usage = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/embeddings"))
            .header("X-Berkelium-Client", "internal")
            .json(&json!({
                "model": "embeddinggemma-2-740m",
                "input": ["alpha", "beta"]
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp_with_usage.status(), 200);
        let _ = resp_with_usage.bytes().await.unwrap();

        let resp_no_usage = client
            .post(format!("http://127.0.0.1:{proxy_port}/v1/embeddings"))
            .header("X-Berkelium-Client", "internal")
            .json(&json!({
                "model": "embeddinggemma-2-740m",
                "input": ["gamma"]
            }))
            .send()
            .await
            .unwrap();
        assert_eq!(resp_no_usage.status(), 200);
        let _ = resp_no_usage.bytes().await.unwrap();

        tokio::time::sleep(Duration::from_millis(80)).await;
        assert!(store.flush(Duration::from_secs(2)));

        {
            let conn = store.read_connection().lock().unwrap();
            let mut stmt = conn
                .prepare(
                    "SELECT endpoint, model, status_code, prompt_tokens, completion_tokens, total_tokens, is_streaming, client_type
                     FROM request_telemetry
                     ORDER BY total_tokens DESC",
                )
                .unwrap();
            let rows: Vec<(String, Option<String>, i32, i64, i64, i64, bool, String)> = stmt
                .query_map([], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                    ))
                })
                .unwrap()
                .map(|r| r.unwrap())
                .collect();

            assert_eq!(rows.len(), 2);
            assert_eq!(
                rows[0],
                (
                    "/v1/embeddings".to_string(),
                    Some("embeddinggemma-2-740m".to_string()),
                    200,
                    11,
                    0,
                    11,
                    false,
                    "internal".to_string()
                )
            );
            assert_eq!(
                rows[1],
                (
                    "/v1/embeddings".to_string(),
                    Some("embeddinggemma-2-740m".to_string()),
                    200,
                    0,
                    0,
                    0,
                    false,
                    "internal".to_string()
                )
            );
        }

        controller.shutdown();
        upstream_handle.abort();
        store.shutdown(Duration::from_secs(2));
    }
}
