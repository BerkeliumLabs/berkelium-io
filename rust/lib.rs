pub mod analytics;
pub mod dialog;
pub mod events;
pub mod litert;
pub mod logs;
pub mod models;
pub mod paths;
pub mod prereqs;
pub mod process;
pub mod proxy;
pub mod secrets;
pub mod server;
pub mod settings;
pub mod state;
pub mod sysinfo_probe;

use std::sync::Arc;
use std::time::Duration;

use analytics::AnalyticsStore;
use paths::AppPaths;
use serde::Deserialize;
use state::{AppState, DEFAULT_INTERNAL_SERVE_PORT, DuckdbLifecycleState, DuckdbStatus};

#[derive(Deserialize)]
struct BootPorts {
    proxy_port: Option<u16>,
    internal_serve_port: Option<u16>,
}

fn read_boot_ports(settings_path: &std::path::Path) -> (u16, u16) {
    let Ok(raw) = std::fs::read_to_string(settings_path) else {
        return (settings::DEFAULT_PROXY_PORT, DEFAULT_INTERNAL_SERVE_PORT);
    };
    let Ok(parsed) = serde_json::from_str::<BootPorts>(&raw) else {
        return (settings::DEFAULT_PROXY_PORT, DEFAULT_INTERNAL_SERVE_PORT);
    };
    let proxy_port = parsed
        .proxy_port
        .filter(|&p| p >= 1024)
        .unwrap_or(settings::DEFAULT_PROXY_PORT);
    let internal_port = parsed
        .internal_serve_port
        .filter(|&p| p >= 1024 && p != proxy_port)
        .unwrap_or(DEFAULT_INTERNAL_SERVE_PORT);
    (proxy_port, internal_port)
}

pub async fn init_app(start_proxy: bool) -> Arc<AppState> {
    let state = Arc::new(AppState::default());

    if let Some(paths) = AppPaths::resolve() {
        if let Err(err) = paths.create_directories() {
            eprintln!("[startup] failed to create app directories: {err}");
        }

        let (proxy_port, internal_port) = read_boot_ports(&paths.settings);
        {
            let mut active = state
                .active_config
                .lock()
                .expect("active config lock poisoned");
            active.proxy_port = proxy_port;
            active.internal_serve_port = internal_port;
        }
        state.proxy.set_upstream_port(internal_port);

        if start_proxy {
            let db_path_str = paths.analytics_database.to_string_lossy().into_owned();
            let analytics_arc = match AnalyticsStore::open(&paths.analytics_database) {
                Ok(store) => {
                    let arc = Arc::new(store);
                    *state.analytics.lock().expect("analytics lock poisoned") =
                        Some(Arc::clone(&arc));
                    *state
                        .duckdb_status
                        .lock()
                        .expect("duckdb status lock poisoned") = DuckdbStatus {
                        state: DuckdbLifecycleState::Ready,
                        path: Some(db_path_str),
                        error: None,
                    };
                    Some(arc)
                }
                Err(err) => {
                    eprintln!("[startup] SQLite analytics unavailable: {err}");
                    *state
                        .duckdb_status
                        .lock()
                        .expect("duckdb status lock poisoned") = DuckdbStatus {
                        state: DuckdbLifecycleState::Error,
                        path: Some(db_path_str),
                        error: Some(err),
                    };
                    None
                }
            };

            if let Err(err) =
                state
                    .proxy
                    .start(proxy_port, analytics_arc, Some(state.events.clone()))
            {
                eprintln!("[startup] proxy failed to start on port {proxy_port}: {err}");
            }
        }
    }

    state
}

pub fn shutdown_app(state: &AppState) {
    models::shutdown_active_model_job(state);
    litert::shutdown_managed_engine(state);
    state.proxy.shutdown();
    let store = state
        .analytics
        .lock()
        .expect("analytics lock poisoned")
        .clone();
    if let Some(store) = store {
        store.shutdown(Duration::from_secs(2));
    }
}
