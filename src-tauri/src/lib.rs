// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
mod analytics;
mod litert;
mod logs;
mod models;
mod paths;
mod prereqs;
mod process;
mod proxy;
mod secrets;
mod settings;
mod state;
mod sysinfo_probe;

use std::sync::Arc;
use std::time::Duration;

use analytics::AnalyticsStore;
use paths::AppPaths;
use serde::Deserialize;
use state::{AppState, DEFAULT_INTERNAL_SERVE_PORT, DuckdbLifecycleState, DuckdbStatus};
use tauri::Manager;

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

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|app| {
            let state = app.state::<AppState>();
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
                        eprintln!("[startup] DuckDB unavailable: {err}");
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

                let _ = state
                    .proxy
                    .start(proxy_port, analytics_arc, Some(app.handle().clone()));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            prereqs::check_prerequisites,
            prereqs::bootstrap_prerequisites,
            litert::ensure_engine_running,
            litert::get_engine_status,
            litert::restart_managed_engine,
            logs::get_logs,
            logs::clear_logs,
            logs::export_logs,
            sysinfo_probe::get_system_specs,
            sysinfo_probe::get_config_limits,
            sysinfo_probe::get_runtime_metrics,
            settings::get_settings,
            settings::save_settings,
            settings::check_port_available,
            settings::apply_port_changes,
            secrets::get_hf_token_status,
            secrets::set_hf_token,
            secrets::clear_hf_token,
            proxy::get_proxy_status,
            proxy::restart_proxy,
            analytics::get_analytics,
            models::list_models,
            models::list_hf_repo_files,
            models::pull_model,
            models::import_model,
            models::cancel_model_job,
            models::get_model_job_status,
            models::remove_model,
            logs::get_logs,
            logs::clear_logs,
            logs::export_logs,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            models::shutdown_active_model_job(&state);
            litert::shutdown_managed_engine(&state);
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
    });
}
