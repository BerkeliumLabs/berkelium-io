use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::Write;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};

use crate::litert::ExternalKillOutcome;
use crate::paths::AppPaths;
use crate::process::TokioCommandRunner;
use crate::state::{
    ActiveConfig, AppState, DEFAULT_INTERNAL_SERVE_PORT, EngineOrigin, EngineStatus,
    ProxyLifecycleState, ProxyStatus,
};
use crate::sysinfo_probe::{ConfigLimits, compute_config_limits, get_system_specs_with_runner};

pub const DEFAULT_PROXY_PORT: u16 = 9379;
pub const MIN_TOKENS: u32 = 256;
pub const MIN_OUTPUT_TOKENS: u32 = 64;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct AppSettings {
    pub proxy_port: u16,
    pub internal_serve_port: u16,
    pub backend: String,
    pub max_num_tokens: u32,
    pub max_output_tokens: u32,
    pub threads: u32,
    pub mtp_enabled: bool,
    pub hf_token_configured: bool,
}

impl AppSettings {
    pub fn defaults_for(limits: &ConfigLimits) -> Self {
        let backend = "cpu".to_string();
        let ceiling = limits
            .per_backend
            .get(&backend)
            .map(|b| b.max_num_tokens)
            .unwrap_or(limits.max_num_tokens);
        let max_num_tokens = ceiling.min(4_096).max(MIN_TOKENS);
        let max_output_tokens = max_num_tokens.min(2_048).max(MIN_OUTPUT_TOKENS);

        Self {
            proxy_port: DEFAULT_PROXY_PORT,
            internal_serve_port: DEFAULT_INTERNAL_SERVE_PORT,
            backend,
            max_num_tokens,
            max_output_tokens,
            threads: limits.threads.clamp(1, 4),
            mtp_enabled: false,
            hf_token_configured: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FieldError {
    pub field: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ClampedField {
    pub field: String,
    pub previous: String,
    pub clamped_to: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LoadSettingsResult {
    pub settings: AppSettings,
    pub clamped: Vec<ClampedField>,
    pub corrupt_recovered: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveSettingsResult {
    pub settings: AppSettings,
    pub restart_required: bool,
}

pub fn startup_config_hash(settings: &AppSettings) -> u64 {
    let mut hasher = DefaultHasher::new();
    settings.internal_serve_port.hash(&mut hasher);
    settings.backend.hash(&mut hasher);
    settings.max_num_tokens.hash(&mut hasher);
    settings.threads.hash(&mut hasher);
    settings.mtp_enabled.hash(&mut hasher);
    hasher.finish()
}

pub fn startup_hash_from_active(active: &ActiveConfig) -> u64 {
    let mut hasher = DefaultHasher::new();
    active.internal_serve_port.hash(&mut hasher);
    active.backend.hash(&mut hasher);
    active.max_num_tokens.hash(&mut hasher);
    active.threads.hash(&mut hasher);
    active.mtp_enabled.hash(&mut hasher);
    hasher.finish()
}

pub fn backend_token_ceiling(limits: &ConfigLimits, backend: &str) -> u32 {
    limits
        .per_backend
        .get(backend)
        .map(|b| b.max_num_tokens)
        .unwrap_or(limits.max_num_tokens)
}

pub fn validate(settings: &AppSettings, limits: &ConfigLimits) -> Result<(), Vec<FieldError>> {
    let mut errors = Vec::new();

    if settings.proxy_port < 1024 {
        errors.push(FieldError {
            field: "proxy_port".to_string(),
            message: "Proxy port must be between 1024 and 65535.".to_string(),
        });
    }
    if settings.internal_serve_port < 1024 {
        errors.push(FieldError {
            field: "internal_serve_port".to_string(),
            message: "Internal serve port must be between 1024 and 65535.".to_string(),
        });
    }
    if settings.proxy_port == settings.internal_serve_port {
        errors.push(FieldError {
            field: "internal_serve_port".to_string(),
            message: "Internal serve port must differ from proxy port.".to_string(),
        });
    }
    if !limits.backends.iter().any(|b| b == &settings.backend) {
        errors.push(FieldError {
            field: "backend".to_string(),
            message: format!("Backend `{}` is not available on this machine.", settings.backend),
        });
    }

    let ceiling = backend_token_ceiling(limits, &settings.backend);
    if settings.max_num_tokens < MIN_TOKENS || settings.max_num_tokens > ceiling {
        errors.push(FieldError {
            field: "max_num_tokens".to_string(),
            message: format!("Context tokens must be between {MIN_TOKENS} and {ceiling}."),
        });
    }
    if settings.max_output_tokens < MIN_OUTPUT_TOKENS || settings.max_output_tokens > ceiling {
        errors.push(FieldError {
            field: "max_output_tokens".to_string(),
            message: format!("Max output tokens must be between {MIN_OUTPUT_TOKENS} and {ceiling}."),
        });
    } else if settings.max_output_tokens > settings.max_num_tokens {
        errors.push(FieldError {
            field: "max_output_tokens".to_string(),
            message: "Max output tokens cannot exceed max context tokens.".to_string(),
        });
    }
    if settings.threads < 1 || settings.threads > limits.threads {
        errors.push(FieldError {
            field: "threads".to_string(),
            message: format!("Threads must be between 1 and {}.", limits.threads),
        });
    }

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors)
    }
}

pub fn clamp(settings: &AppSettings, limits: &ConfigLimits) -> (AppSettings, Vec<ClampedField>) {
    let mut out = settings.clone();
    let mut clamped = Vec::new();

    if out.proxy_port < 1024 {
        clamped.push(ClampedField {
            field: "proxy_port".to_string(),
            previous: out.proxy_port.to_string(),
            clamped_to: DEFAULT_PROXY_PORT.to_string(),
            reason: "Reserved system port (< 1024)".to_string(),
        });
        out.proxy_port = DEFAULT_PROXY_PORT;
    }

    if out.internal_serve_port < 1024 || out.internal_serve_port == out.proxy_port {
        let fallback = if out.proxy_port == DEFAULT_INTERNAL_SERVE_PORT {
            19380
        } else {
            DEFAULT_INTERNAL_SERVE_PORT
        };
        clamped.push(ClampedField {
            field: "internal_serve_port".to_string(),
            previous: out.internal_serve_port.to_string(),
            clamped_to: fallback.to_string(),
            reason: "Invalid or colliding port".to_string(),
        });
        out.internal_serve_port = fallback;
    }

    if !limits.backends.iter().any(|b| b == &out.backend) {
        clamped.push(ClampedField {
            field: "backend".to_string(),
            previous: out.backend.clone(),
            clamped_to: "cpu".to_string(),
            reason: "Accelerator not detected on this hardware".to_string(),
        });
        out.backend = "cpu".to_string();
    }

    let ceiling = backend_token_ceiling(limits, &out.backend);
    let clamped_num = out.max_num_tokens.clamp(MIN_TOKENS, ceiling);
    if clamped_num != out.max_num_tokens {
        clamped.push(ClampedField {
            field: "max_num_tokens".to_string(),
            previous: out.max_num_tokens.to_string(),
            clamped_to: clamped_num.to_string(),
            reason: format!("Hardware ceiling is {ceiling}"),
        });
        out.max_num_tokens = clamped_num;
    }

    let out_ceiling = out.max_num_tokens.min(ceiling);
    let clamped_out = out.max_output_tokens.clamp(MIN_OUTPUT_TOKENS, out_ceiling);
    if clamped_out != out.max_output_tokens {
        clamped.push(ClampedField {
            field: "max_output_tokens".to_string(),
            previous: out.max_output_tokens.to_string(),
            clamped_to: clamped_out.to_string(),
            reason: format!("Bounded by context/hardware ceiling ({out_ceiling})"),
        });
        out.max_output_tokens = clamped_out;
    }

    let clamped_threads = out.threads.clamp(1, limits.threads);
    if clamped_threads != out.threads {
        clamped.push(ClampedField {
            field: "threads".to_string(),
            previous: out.threads.to_string(),
            clamped_to: clamped_threads.to_string(),
            reason: format!("Logical core count is {}", limits.threads),
        });
        out.threads = clamped_threads;
    }

    (out, clamped)
}

pub fn merge_litert_config(existing_raw: Option<&str>, settings: &AppSettings) -> serde_json::Value {
    let mut root = existing_raw
        .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
        .and_then(|v| match v {
            serde_json::Value::Object(map) => Some(map),
            _ => None,
        })
        .unwrap_or_default();

    let mut default_obj = root
        .remove("default")
        .and_then(|v| match v {
            serde_json::Value::Object(map) => Some(map),
            _ => None,
        })
        .unwrap_or_default();

    default_obj.insert(
        "backend".to_string(),
        serde_json::Value::String(settings.backend.clone()),
    );
    default_obj.insert(
        "cpu_thread_count".to_string(),
        serde_json::Value::Number(settings.threads.into()),
    );
    default_obj.insert(
        "max_num_tokens".to_string(),
        serde_json::Value::Number(settings.max_num_tokens.into()),
    );
    default_obj.insert(
        "enable_speculative_decoding".to_string(),
        serde_json::Value::Bool(settings.mtp_enabled),
    );

    root.insert("default".to_string(), serde_json::Value::Object(default_obj));
    serde_json::Value::Object(root)
}

pub fn atomic_write_json(path: &Path, value: &serde_json::Value) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("failed to create directory `{}`: {e}", parent.display()))?;
    }

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("config.json");
    let tmp_path = path.with_file_name(format!("{file_name}.tmp.{}", std::process::id()));

    let bytes =
        serde_json::to_vec_pretty(value).map_err(|e| format!("failed to serialize JSON: {e}"))?;
    {
        let mut file = std::fs::File::create(&tmp_path)
            .map_err(|e| format!("failed to create temp file `{}`: {e}", tmp_path.display()))?;
        file.write_all(&bytes)
            .map_err(|e| format!("failed to write temp file: {e}"))?;
        file.sync_all()
            .map_err(|e| format!("failed to sync temp file: {e}"))?;
    }

    std::fs::rename(&tmp_path, path)
        .map_err(|e| format!("failed to replace `{}`: {e}", path.display()))?;
    Ok(())
}

pub fn load_settings_from_paths(
    settings_path: &Path,
    limits: &ConfigLimits,
) -> Result<LoadSettingsResult, String> {
    if !settings_path.exists() {
        return Ok(LoadSettingsResult {
            settings: AppSettings::defaults_for(limits),
            clamped: vec![],
            corrupt_recovered: false,
        });
    }

    let raw = std::fs::read_to_string(settings_path)
        .map_err(|e| format!("failed to read `{}`: {e}", settings_path.display()))?;

    match serde_json::from_str::<AppSettings>(&raw) {
        Ok(parsed) => {
            let (clamped_settings, clamped) = clamp(&parsed, limits);
            Ok(LoadSettingsResult {
                settings: clamped_settings,
                clamped,
                corrupt_recovered: false,
            })
        }
        Err(_) => {
            let backup_path = settings_path.with_file_name("settings.json.bak");
            let _ = std::fs::rename(settings_path, backup_path);
            Ok(LoadSettingsResult {
                settings: AppSettings::defaults_for(limits),
                clamped: vec![],
                corrupt_recovered: true,
            })
        }
    }
}

pub fn save_settings_to_paths(
    settings_path: &Path,
    config_path: &Path,
    settings: &AppSettings,
    limits: &ConfigLimits,
) -> Result<(), String> {
    if let Err(errors) = validate(settings, limits) {
        let joined = errors
            .into_iter()
            .map(|e| format!("{}: {}", e.field, e.message))
            .collect::<Vec<_>>()
            .join("; ");
        return Err(joined);
    }

    let settings_val =
        serde_json::to_value(settings).map_err(|e| format!("serialize settings: {e}"))?;
    atomic_write_json(settings_path, &settings_val)?;

    let existing_cfg = std::fs::read_to_string(config_path).ok();
    let merged_cfg = merge_litert_config(existing_cfg.as_deref(), settings);
    atomic_write_json(config_path, &merged_cfg)?;

    Ok(())
}

fn sync_active_config(state: &AppState, settings: &AppSettings) {
    let mut active = state
        .active_config
        .lock()
        .expect("active config lock poisoned");
    *active = ActiveConfig {
        proxy_port: settings.proxy_port,
        internal_serve_port: settings.internal_serve_port,
        backend: settings.backend.clone(),
        max_num_tokens: settings.max_num_tokens,
        max_output_tokens: settings.max_output_tokens,
        threads: settings.threads,
        mtp_enabled: settings.mtp_enabled,
    };
}

async fn resolve_limits(state: &AppState) -> ConfigLimits {
    let cached = state
        .system_specs
        .lock()
        .expect("system specs lock poisoned")
        .clone();
    let specs = match cached {
        Some(s) => s,
        None => {
            let runner = TokioCommandRunner;
            let s = get_system_specs_with_runner(&runner).await;
            *state
                .system_specs
                .lock()
                .expect("system specs lock poisoned") = Some(s.clone());
            s
        }
    };
    compute_config_limits(&specs)
}

pub async fn get_settings(state: &AppState) -> Result<LoadSettingsResult, String> {
    let paths = AppPaths::resolve().ok_or("Unable to resolve application data directory.")?;
    let limits = resolve_limits(state).await;
    let mut result = load_settings_from_paths(&paths.settings, &limits)?;
    result.settings.hf_token_configured =
        crate::secrets::has_hf_token(state);
    sync_active_config(state, &result.settings);
    Ok(result)
}

pub fn is_port_bindable(port: u16) -> bool {
    port >= 1024 && std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn is_port_owned_by_app(state: &AppState, field: &str, port: u16) -> bool {
    match field {
        "proxy_port" => {
            let status = state.proxy.status();
            status.state == ProxyLifecycleState::Running && status.port == port
        }
        "internal_serve_port" => {
            let status = state.get_engine_status();
            status.origin != EngineOrigin::None && status.port == port
        }
        _ => false,
    }
}

fn ensure_ports_available(state: &AppState, settings: &AppSettings) -> Result<(), String> {
    let ui_port = state.ui_port.load(Ordering::Relaxed);
    if ui_port != 0 && settings.proxy_port == ui_port {
        return Err(format!(
            "proxy_port: Port {} is currently used by the Control-Plane UI.",
            settings.proxy_port
        ));
    }
    if ui_port != 0 && settings.internal_serve_port == ui_port {
        return Err(format!(
            "internal_serve_port: Port {} is currently used by the Control-Plane UI.",
            settings.internal_serve_port
        ));
    }
    if !is_port_owned_by_app(state, "proxy_port", settings.proxy_port)
        && !is_port_bindable(settings.proxy_port)
    {
        return Err(format!(
            "proxy_port: Port {} is already in use.",
            settings.proxy_port
        ));
    }
    if !is_port_owned_by_app(state, "internal_serve_port", settings.internal_serve_port)
        && !is_port_bindable(settings.internal_serve_port)
    {
        return Err(format!(
            "internal_serve_port: Port {} is already in use.",
            settings.internal_serve_port
        ));
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplyPortChangesResult {
    pub settings: AppSettings,
    pub proxy_status: ProxyStatus,
    pub engine_status: EngineStatus,
    pub external_kill: Option<ExternalKillOutcome>,
}

pub fn check_port_available(
    state: &AppState,
    field: String,
    port: u16,
) -> Result<bool, String> {
    if port < 1024 {
        return Ok(false);
    }
    let ui_port = state.ui_port.load(Ordering::Relaxed);
    if ui_port != 0 && port == ui_port {
        return Ok(false);
    }
    if is_port_owned_by_app(state, &field, port) {
        return Ok(true);
    }
    Ok(is_port_bindable(port))
}

pub async fn save_settings(
    state: &AppState,
    mut settings: AppSettings,
) -> Result<SaveSettingsResult, String> {
    let paths = AppPaths::resolve().ok_or("Unable to resolve application data directory.")?;
    let limits = resolve_limits(state).await;
    settings.hf_token_configured = crate::secrets::has_hf_token(state);
    ensure_ports_available(state, &settings)?;

    save_settings_to_paths(&paths.settings, &paths.litert_config_managed, &settings, &limits)?;
    sync_active_config(state, &settings);

    let engine = state.get_engine_status();
    let started_hash = *state
        .started_config_hash
        .lock()
        .expect("started config hash lock poisoned");
    let restart_required = engine.origin == EngineOrigin::Managed
        && started_hash.is_some_and(|h| h != startup_config_hash(&settings));

    Ok(SaveSettingsResult {
        settings,
        restart_required,
    })
}

pub async fn apply_port_changes(
    state: Arc<AppState>,
    mut settings: AppSettings,
) -> Result<ApplyPortChangesResult, String> {
    let paths = AppPaths::resolve().ok_or("Unable to resolve application data directory.")?;
    let limits = resolve_limits(&state).await;
    settings.hf_token_configured = crate::secrets::has_hf_token(&state);
    ensure_ports_available(&state, &settings)?;

    let (old_proxy_port, old_internal_port) = {
        let cfg = state
            .active_config
            .lock()
            .expect("active config lock poisoned");
        (cfg.proxy_port, cfg.internal_serve_port)
    };

    save_settings_to_paths(&paths.settings, &paths.litert_config_managed, &settings, &limits)?;

    if settings.proxy_port != old_proxy_port
        || state.proxy.status().state != ProxyLifecycleState::Running
    {
        let analytics = state
            .analytics
            .lock()
            .expect("analytics lock poisoned")
            .clone();
        if let Err(err) = state
            .proxy
            .start(settings.proxy_port, analytics, Some(state.events.clone()))
        {
            return Err(format!("proxy_port: {err}"));
        }
    }

    sync_active_config(&state, &settings);

    let mut external_kill: Option<ExternalKillOutcome> = None;
    if settings.internal_serve_port != old_internal_port {
        state.proxy.set_upstream_port(settings.internal_serve_port);
        let engine = state.get_engine_status();
        match engine.origin {
            EngineOrigin::Managed => {
                crate::litert::restart_managed_engine(Arc::clone(&state)).await?;
            }
            EngineOrigin::External => {
                let outcome = crate::litert::terminate_external_engine(old_internal_port).await;
                external_kill = Some(outcome);
                crate::litert::ensure_engine_running(Arc::clone(&state)).await?;
            }
            EngineOrigin::None => {
                crate::litert::ensure_engine_running(Arc::clone(&state)).await?;
            }
        }
    }

    Ok(ApplyPortChangesResult {
        settings,
        proxy_status: state.proxy.status(),
        engine_status: state.get_engine_status(),
        external_kill,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sysinfo_probe::{SystemSpecs, compute_config_limits};

    fn sample_limits() -> ConfigLimits {
        let specs = SystemSpecs {
            total_ram_bytes: 12 * 1024 * 1024 * 1024,
            logical_cores: 8,
            gpu_name: Some("Test GPU".to_string()),
            gpu_vram_bytes: Some(4 * 1024 * 1024 * 1024),
            ..Default::default()
        };
        compute_config_limits(&specs)
    }

    #[test]
    fn validate_rejects_port_collisions_and_unavailable_backends() {
        let limits = sample_limits();
        let mut s = AppSettings::defaults_for(&limits);
        s.internal_serve_port = s.proxy_port;
        s.backend = "npu".to_string();
        let errs = validate(&s, &limits).unwrap_err();
        assert!(errs.iter().any(|e| e.field == "internal_serve_port"));
        assert!(errs.iter().any(|e| e.field == "backend"));
    }

    #[test]
    fn clamp_reduces_stale_settings_to_hardware_bounds() {
        let limits = sample_limits();
        let stale = AppSettings {
            proxy_port: 80,
            internal_serve_port: 80,
            backend: "npu".to_string(),
            max_num_tokens: 32_768,
            max_output_tokens: 16_384,
            threads: 64,
            mtp_enabled: true,
            hf_token_configured: false,
        };
        let (clamped, notes) = clamp(&stale, &limits);
        assert_eq!(clamped.proxy_port, DEFAULT_PROXY_PORT);
        assert_eq!(clamped.backend, "cpu");
        assert_eq!(clamped.max_num_tokens, 4_096);
        assert_eq!(clamped.max_output_tokens, 4_096);
        assert_eq!(clamped.threads, 8);
        assert!(notes.len() >= 5);
    }

    #[test]
    fn atomic_save_and_corrupt_recovery_preserve_unknown_config_keys() {
        let dir = tempfile::tempdir().unwrap();
        let settings_path = dir.path().join("settings.json");
        let config_path = dir.path().join("config.json");
        let limits = sample_limits();

        std::fs::write(
            &config_path,
            r#"{"models":{"gemma":{"backend":"gpu"}},"default":{"custom_flag":42}}"#,
        )
        .unwrap();

        let settings = AppSettings::defaults_for(&limits);
        save_settings_to_paths(&settings_path, &config_path, &settings, &limits).unwrap();

        let cfg_raw = std::fs::read_to_string(&config_path).unwrap();
        let cfg_val: serde_json::Value = serde_json::from_str(&cfg_raw).unwrap();
        assert_eq!(cfg_val["models"]["gemma"]["backend"], "gpu");
        assert_eq!(cfg_val["default"]["custom_flag"], 42);
        assert_eq!(cfg_val["default"]["backend"], "cpu");
        assert_eq!(cfg_val["default"]["cpu_thread_count"], settings.threads);

        let loaded = load_settings_from_paths(&settings_path, &limits).unwrap();
        assert_eq!(loaded.settings, settings);
        assert!(!loaded.corrupt_recovered);

        std::fs::write(&settings_path, "{corrupt json").unwrap();
        let recovered = load_settings_from_paths(&settings_path, &limits).unwrap();
        assert!(recovered.corrupt_recovered);
        assert!(dir.path().join("settings.json.bak").exists());
    }

    #[tokio::test]
    async fn occupied_port_is_rejected_and_owned_port_is_exempt() {
        let occupant = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let occupied_port = occupant.local_addr().unwrap().port();
        assert!(!is_port_bindable(occupied_port));
        assert!(!is_port_bindable(80));

        let state = AppState::default();
        let limits = sample_limits();
        let mut s = AppSettings::defaults_for(&limits);
        s.proxy_port = occupied_port;
        let err = ensure_ports_available(&state, &s).unwrap_err();
        assert!(err.starts_with("proxy_port:"));

        // If our own ProxyController holds a running port, ensure_ports_available exempts it.
        drop(occupant);
        state.proxy.start(0, None, None).unwrap();
        let running_port = state.proxy.status().port;
        s.proxy_port = running_port;
        assert!(ensure_ports_available(&state, &s).is_ok());

        // Attempting to rebind to another occupied port fails while keeping running_port alive.
        let occupant2 = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let occupied2 = occupant2.local_addr().unwrap().port();
        assert!(state.proxy.start(occupied2, None, None).is_err());

        // Atomic upstream switch works independently of proxy rebind.
        state.proxy.set_upstream_port(29379);
        assert_eq!(state.proxy.upstream_port(), 29379);

        state.proxy.shutdown();
    }
}
