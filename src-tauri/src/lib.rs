// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
mod analytics;
mod litert;
mod paths;
mod prereqs;
mod process;
mod proxy;
mod secrets;
mod settings;
mod state;
mod sysinfo_probe;

use state::AppState;
use tauri::Manager;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            greet,
            prereqs::check_prerequisites,
            prereqs::bootstrap_prerequisites,
            litert::ensure_engine_running,
            litert::get_engine_status,
            litert::restart_managed_engine,
            sysinfo_probe::get_system_specs,
            sysinfo_probe::get_config_limits,
            settings::get_settings,
            settings::save_settings,
            secrets::get_hf_token_status,
            secrets::set_hf_token,
            secrets::clear_hf_token,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            let state = app_handle.state::<AppState>();
            litert::shutdown_managed_engine(&state);
        }
    });
}
