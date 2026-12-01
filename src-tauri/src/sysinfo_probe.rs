use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sysinfo::System;
use tauri::State;

use crate::process::{CommandRunner, TokioCommandRunner};
use crate::state::{
    AppState, DuckdbStatus, EngineLifecycleState, EngineStatus, ProxyStatus,
};

const PROBE_TIMEOUT: Duration = Duration::from_secs(2);
const GIB: u64 = 1024 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
pub struct SystemSpecs {
    pub total_ram_bytes: u64,
    pub available_ram_bytes: u64,
    pub cpu_brand: String,
    pub physical_cores: usize,
    pub logical_cores: usize,
    pub gpu_name: Option<String>,
    pub gpu_vram_bytes: Option<u64>,
    pub npu_available: bool,
    pub npu_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct BackendLimits {
    pub max_num_tokens: u32,
    pub max_output_tokens: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ConfigLimits {
    pub max_num_tokens: u32,
    pub max_output_tokens: u32,
    pub threads: u32,
    pub backends: Vec<String>,
    pub per_backend: HashMap<String, BackendLimits>,
}

fn tier_for_bytes(bytes: u64) -> u32 {
    let gib = bytes / GIB;
    if gib < 8 {
        2_048
    } else if gib < 16 {
        4_096
    } else if gib < 32 {
        8_192
    } else {
        32_768
    }
}

pub fn compute_config_limits(specs: &SystemSpecs) -> ConfigLimits {
    let ram_ceiling = tier_for_bytes(specs.total_ram_bytes);
    let mut backends = vec!["cpu".to_string()];
    let mut per_backend = HashMap::new();
    per_backend.insert(
        "cpu".to_string(),
        BackendLimits {
            max_num_tokens: ram_ceiling,
            max_output_tokens: ram_ceiling,
        },
    );

    if specs.gpu_name.is_some() {
        backends.push("gpu".to_string());
        let gpu_ceiling = match specs.gpu_vram_bytes {
            Some(vram) if vram > 0 => ram_ceiling.min(tier_for_bytes(vram)),
            _ => ram_ceiling,
        };
        per_backend.insert(
            "gpu".to_string(),
            BackendLimits {
                max_num_tokens: gpu_ceiling,
                max_output_tokens: gpu_ceiling,
            },
        );
    }

    if specs.npu_available {
        backends.push("npu".to_string());
        per_backend.insert(
            "npu".to_string(),
            BackendLimits {
                max_num_tokens: ram_ceiling,
                max_output_tokens: ram_ceiling,
            },
        );
    }

    ConfigLimits {
        max_num_tokens: ram_ceiling,
        max_output_tokens: ram_ceiling,
        threads: specs.logical_cores.clamp(1, 64) as u32,
        backends,
        per_backend,
    }
}

#[cfg(any(target_os = "windows", target_os = "linux", test))]
fn is_software_gpu_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("basic render driver")
        || lower.contains("microsoft remote display")
        || lower.contains("virtual")
        || lower.contains("vnc")
        || lower.contains("rdp")
}

#[cfg(any(target_os = "windows", test))]
#[derive(Debug, Deserialize)]
struct WinGpuRow {
    #[serde(alias = "Name", alias = "name")]
    name: Option<String>,
    #[serde(alias = "AdapterRAM", alias = "adapter_ram")]
    adapter_ram: Option<u64>,
    #[serde(alias = "QwMemorySize", alias = "qw_memory_size")]
    qw_memory_size: Option<u64>,
}

/// Parses JSON output from the Windows CIM/registry GPU query into `(name, vram_bytes)`.
#[cfg(any(target_os = "windows", test))]
pub fn parse_windows_gpu_json(raw: &str) -> Option<(String, Option<u64>)> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return None;
    }

    let rows: Vec<WinGpuRow> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).ok()?
    } else {
        vec![serde_json::from_str(trimmed).ok()?]
    };

    let mut best: Option<(String, Option<u64>)> = None;
    for row in rows {
        let Some(name) = row.name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) else {
            continue;
        };
        if is_software_gpu_name(&name) {
            continue;
        }
        let vram = row
            .qw_memory_size
            .filter(|&v| v > 0)
            .or_else(|| row.adapter_ram.filter(|&v| v > 0));

        match &best {
            None => best = Some((name, vram)),
            Some((_, best_vram)) => {
                if vram.unwrap_or(0) > best_vram.unwrap_or(0) {
                    best = Some((name, vram));
                }
            }
        }
    }
    best
}

#[cfg(any(target_os = "windows", test))]
#[derive(Debug, Deserialize)]
struct WinNpuRow {
    #[serde(alias = "FriendlyName", alias = "friendly_name")]
    friendly_name: Option<String>,
}

/// Parses JSON output from the Windows PnP NPU device query.
#[cfg(any(target_os = "windows", test))]
pub fn parse_windows_npu_json(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "null" {
        return None;
    }

    let rows: Vec<WinNpuRow> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).ok()?
    } else {
        vec![serde_json::from_str(trimmed).ok()?]
    };

    rows.into_iter()
        .filter_map(|r| r.friendly_name)
        .map(|s| s.trim().to_string())
        .find(|s| !s.is_empty())
}

/// Derives Apple Silicon GPU/ANE indicators from `sysctl machdep.cpu.brand_string`.
#[cfg(any(test, target_os = "macos"))]
pub fn parse_macos_sysctl(brand: &str) -> (Option<String>, bool, Option<String>) {
    let trimmed = brand.trim();
    if trimmed.to_ascii_lowercase().contains("apple") {
        (
            Some(format!("{trimmed} GPU (Unified)")),
            true,
            Some("Apple Neural Engine".to_string()),
        )
    } else {
        (None, false, None)
    }
}

/// Extracts GPU name from `vulkaninfo --summary` text output.
#[cfg(any(test, target_os = "linux"))]
pub fn parse_vulkaninfo_summary(raw: &str) -> Option<String> {
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("deviceName") {
            let name = rest.trim_start_matches([' ', '=', ':']).trim();
            if !name.is_empty() && !is_software_gpu_name(name) && !name.to_ascii_lowercase().contains("llvmpipe") {
                return Some(name.to_string());
            }
        }
    }
    None
}

async fn probe_gpu_and_npu(
    runner: &dyn CommandRunner,
    cpu_brand: &str,
) -> (Option<String>, Option<u64>, bool, Option<String>) {
    #[cfg(windows)]
    {
        let _ = cpu_brand;
        let gpu_script = r#"
$regVram = @{}
Get-ItemProperty 'HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\0*' -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.DriverDesc -and $_.'HardwareInformation.qwMemorySize') {
    $regVram[$_.DriverDesc] = [uint64]$_.'HardwareInformation.qwMemorySize'
  }
}
Get-CimInstance Win32_VideoController -ErrorAction SilentlyContinue | ForEach-Object {
  [pscustomobject]@{
    Name = $_.Name
    AdapterRAM = $_.AdapterRAM
    QwMemorySize = $regVram[$_.Name]
  }
} | ConvertTo-Json -Compress
"#;
        let npu_script = r#"
Get-PnpDevice -Status OK -ErrorAction SilentlyContinue | Where-Object {
  $_.Class -in @('ComputeAccelerator','NeuralProcessor') -or $_.FriendlyName -match 'NPU|Neural'
} | Select-Object FriendlyName | ConvertTo-Json -Compress
"#;
        let gpu_args = ["-NoProfile", "-NonInteractive", "-Command", gpu_script];
        let npu_args = ["-NoProfile", "-NonInteractive", "-Command", npu_script];
        let (gpu_res, npu_res) = tokio::join!(
            runner.run_capture("powershell", &gpu_args, PROBE_TIMEOUT),
            runner.run_capture("powershell", &npu_args, PROBE_TIMEOUT)
        );

        let (gpu_name, gpu_vram) = gpu_res
            .ok()
            .filter(|o| o.success)
            .and_then(|o| parse_windows_gpu_json(&o.stdout))
            .map(|(n, v)| (Some(n), v))
            .unwrap_or((None, None));

        let npu_name = npu_res
            .ok()
            .filter(|o| o.success)
            .and_then(|o| parse_windows_npu_json(&o.stdout));

        (gpu_name, gpu_vram, npu_name.is_some(), npu_name)
    }

    #[cfg(target_os = "macos")]
    {
        let brand_out = runner
            .run_capture("sysctl", &["-n", "machdep.cpu.brand_string"], PROBE_TIMEOUT)
            .await
            .ok()
            .filter(|o| o.success)
            .map(|o| o.stdout)
            .unwrap_or_else(|| cpu_brand.to_string());
        let (gpu_name, npu_available, npu_name) = parse_macos_sysctl(&brand_out);
        (gpu_name, None, npu_available, npu_name)
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let _ = cpu_brand;
        let mut gpu_name = None;
        let mut gpu_vram = None;

        if let Ok(entries) = std::fs::read_dir("/sys/class/drm") {
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !name.starts_with("card") || name.contains('-') {
                    continue;
                }
                let dev_dir = entry.path().join("device");
                if let Ok(vram_str) = std::fs::read_to_string(dev_dir.join("mem_info_vram_total")) {
                    if let Ok(vram) = vram_str.trim().parse::<u64>() {
                        if vram > gpu_vram.unwrap_or(0) {
                            gpu_vram = Some(vram);
                            gpu_name = Some(format!("DRM GPU ({name})"));
                        }
                    }
                }
            }
        }

        if let Ok(out) = runner
            .run_capture("vulkaninfo", &["--summary"], PROBE_TIMEOUT)
            .await
        {
            if out.success {
                if let Some(vk_name) = parse_vulkaninfo_summary(&out.stdout) {
                    gpu_name = Some(vk_name);
                }
            }
        }

        let npu_name = std::fs::read_dir("/dev")
            .ok()
            .and_then(|entries| {
                entries
                    .flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .find(|n| n.starts_with("accel"))
                    .map(|n| format!("Linux NPU (/dev/{n})"))
            });

        (gpu_name, gpu_vram, npu_name.is_some(), npu_name)
    }
}

pub async fn get_system_specs_with_runner(runner: &dyn CommandRunner) -> SystemSpecs {
    let mut sys = System::new_all();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    let cpu_brand = sys
        .cpus()
        .first()
        .map(|cpu| cpu.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown CPU".to_string());
    let physical_cores = sys
        .physical_core_count()
        .unwrap_or_else(|| sys.cpus().len().max(1));
    let logical_cores = sys.cpus().len().max(1);
    let total_ram_bytes = sys.total_memory();
    let available_ram_bytes = sys.available_memory();

    let (gpu_name, gpu_vram_bytes, npu_available, npu_name) =
        probe_gpu_and_npu(runner, &cpu_brand).await;

    SystemSpecs {
        total_ram_bytes,
        available_ram_bytes,
        cpu_brand,
        physical_cores,
        logical_cores,
        gpu_name,
        gpu_vram_bytes,
        npu_available,
        npu_name,
    }
}

#[tauri::command]
pub async fn get_system_specs(
    state: State<'_, AppState>,
    refresh: Option<bool>,
) -> Result<SystemSpecs, String> {
    if !refresh.unwrap_or(false) {
        if let Some(cached) = state
            .system_specs
            .lock()
            .expect("system specs lock poisoned")
            .clone()
        {
            return Ok(cached);
        }
    }

    let runner = TokioCommandRunner;
    let specs = get_system_specs_with_runner(&runner).await;
    *state
        .system_specs
        .lock()
        .expect("system specs lock poisoned") = Some(specs.clone());
    Ok(specs)
}

#[tauri::command]
pub async fn get_config_limits(
    state: State<'_, AppState>,
) -> Result<ConfigLimits, String> {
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
    Ok(compute_config_limits(&specs))
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RuntimeMetrics {
    pub timestamp: String,
    pub engine: EngineStatus,
    pub proxy: ProxyStatus,
    pub duckdb: DuckdbStatus,
    pub active_model: Option<String>,
    pub system_cpu_pct: f32,
    pub system_ram_used_bytes: u64,
    pub system_ram_total_bytes: u64,
    pub process_cpu_pct: Option<f32>,
    pub process_ram_bytes: Option<u64>,
    pub gpu_util_pct: Option<f32>,
    pub gpu_vram_used_bytes: Option<u64>,
    pub gpu_vram_total_bytes: Option<u64>,
    pub npu_active: Option<bool>,
}

pub fn is_litert_process_name_or_cmd(name: &str, cmd_args: &[String]) -> bool {
    let lower_name = name.to_ascii_lowercase();
    if lower_name.contains("litert-lm") || lower_name.contains("litert_lm") {
        return true;
    }
    let joined = cmd_args.join(" ").to_ascii_lowercase();
    joined.contains("litert-lm") && joined.contains("serve")
}

pub fn collect_runtime_metrics(
    sys: &mut System,
    managed_pid: Option<u32>,
    engine: EngineStatus,
    proxy: ProxyStatus,
    duckdb: DuckdbStatus,
    active_model: Option<String>,
    gpu_vram_total_bytes: Option<u64>,
) -> RuntimeMetrics {
    sys.refresh_cpu_usage();
    sys.refresh_memory();
    sys.refresh_processes_specifics(
        sysinfo::ProcessesToUpdate::All,
        true,
        sysinfo::ProcessRefreshKind::nothing()
            .with_cpu()
            .with_memory(),
    );

    let system_cpu_pct = sys.global_cpu_usage().clamp(0.0, 100.0);
    let system_ram_total_bytes = sys.total_memory();
    let system_ram_used_bytes = sys.used_memory().min(system_ram_total_bytes);
    let logical_cores = sys.cpus().len().max(1) as f32;

    let proc_ref = managed_pid
        .and_then(|pid| sys.process(sysinfo::Pid::from_u32(pid)))
        .or_else(|| {
            if engine.state == EngineLifecycleState::AttachedExternal
                || engine.state == EngineLifecycleState::Running
            {
                sys.processes().values().find(|p| {
                    let name = p.name().to_string_lossy();
                    let args: Vec<String> = p
                        .cmd()
                        .iter()
                        .map(|s| s.to_string_lossy().into_owned())
                        .collect();
                    is_litert_process_name_or_cmd(&name, &args)
                })
            } else {
                None
            }
        });

    let (process_cpu_pct, process_ram_bytes) = match proc_ref {
        Some(p) => (
            Some((p.cpu_usage() / logical_cores).clamp(0.0, 100.0)),
            Some(p.memory()),
        ),
        None => (None, None),
    };

    RuntimeMetrics {
        timestamp: chrono::Utc::now().to_rfc3339(),
        engine,
        proxy,
        duckdb,
        active_model,
        system_cpu_pct,
        system_ram_used_bytes,
        system_ram_total_bytes,
        process_cpu_pct,
        process_ram_bytes,
        gpu_util_pct: None,
        gpu_vram_used_bytes: None,
        gpu_vram_total_bytes,
        npu_active: None,
    }
}

#[tauri::command]
pub async fn get_runtime_metrics(state: State<'_, AppState>) -> Result<RuntimeMetrics, String> {
    let engine = state
        .engine_status
        .lock()
        .expect("engine status lock poisoned")
        .clone();
    let proxy = state.proxy.status();
    let duckdb = state
        .duckdb_status
        .lock()
        .expect("duckdb status lock poisoned")
        .clone();
    let managed_pid = state
        .engine_child
        .lock()
        .expect("engine child lock poisoned")
        .as_ref()
        .and_then(|c| c.id());
    let gpu_vram_total_bytes = state
        .system_specs
        .lock()
        .expect("system specs lock poisoned")
        .as_ref()
        .and_then(|s| s.gpu_vram_bytes);
    let analytics_store = state
        .analytics
        .lock()
        .expect("analytics lock poisoned")
        .clone();

    let active_model = match analytics_store {
        Some(store) => tokio::task::spawn_blocking(move || store.latest_model().ok().flatten())
            .await
            .ok()
            .flatten(),
        None => None,
    };

    let mut sys = state
        .runtime_sysinfo
        .lock()
        .expect("runtime sysinfo lock poisoned");
    Ok(collect_runtime_metrics(
        &mut sys,
        managed_pid,
        engine,
        proxy,
        duckdb,
        active_model,
        gpu_vram_total_bytes,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_gpu_parser_filters_software_and_picks_largest_vram() {
        let json = r#"[
            {"Name": "Microsoft Basic Render Driver", "AdapterRAM": 0, "QwMemorySize": null},
            {"Name": "Intel(R) UHD Graphics", "AdapterRAM": 1073741824, "QwMemorySize": null},
            {"Name": "NVIDIA GeForce RTX 4080", "AdapterRAM": 4293918720, "QwMemorySize": 17179869184}
        ]"#;
        let parsed = parse_windows_gpu_json(json);
        assert_eq!(
            parsed,
            Some(("NVIDIA GeForce RTX 4080".to_string(), Some(17_179_869_184)))
        );
    }

    #[test]
    fn windows_gpu_parser_handles_single_object_and_empty() {
        assert_eq!(parse_windows_gpu_json(""), None);
        assert_eq!(parse_windows_gpu_json("null"), None);
        let single = r#"{"Name": "AMD Radeon RX 7800 XT", "AdapterRAM": 4293918720, "QwMemorySize": null}"#;
        assert_eq!(
            parse_windows_gpu_json(single),
            Some(("AMD Radeon RX 7800 XT".to_string(), Some(4_293_918_720)))
        );
    }

    #[test]
    fn windows_npu_parser_extracts_friendly_name() {
        assert_eq!(parse_windows_npu_json(""), None);
        let single = r#"{"FriendlyName": "Intel(R) AI Boost"}"#;
        assert_eq!(
            parse_windows_npu_json(single),
            Some("Intel(R) AI Boost".to_string())
        );
    }

    #[test]
    fn macos_sysctl_detects_apple_silicon() {
        let (gpu, npu_ok, npu_name) = parse_macos_sysctl("Apple M3 Pro");
        assert_eq!(gpu.as_deref(), Some("Apple M3 Pro GPU (Unified)"));
        assert!(npu_ok);
        assert_eq!(npu_name.as_deref(), Some("Apple Neural Engine"));

        let (gpu2, npu_ok2, _) = parse_macos_sysctl("Intel(R) Core(TM) i7");
        assert!(gpu2.is_none());
        assert!(!npu_ok2);
    }

    #[test]
    fn vulkaninfo_summary_ignores_llvmpipe() {
        let text = "deviceName = llvmpipe (LLVM 15.0.7, 256 bits)\ndeviceName = AMD Radeon RX 7600\n";
        assert_eq!(
            parse_vulkaninfo_summary(text),
            Some("AMD Radeon RX 7600".to_string())
        );
    }

    #[test]
    fn compute_config_limits_enforces_ram_tiers_and_vram_clamping() {
        let mut specs = SystemSpecs {
            total_ram_bytes: 6 * GIB,
            logical_cores: 4,
            ..Default::default()
        };
        let limits_6g = compute_config_limits(&specs);
        assert_eq!(limits_6g.max_num_tokens, 2_048);
        assert_eq!(limits_6g.threads, 4);
        assert_eq!(limits_6g.backends, vec!["cpu"]);

        specs.total_ram_bytes = 12 * GIB;
        assert_eq!(compute_config_limits(&specs).max_num_tokens, 4_096);

        specs.total_ram_bytes = 24 * GIB;
        assert_eq!(compute_config_limits(&specs).max_num_tokens, 8_192);

        specs.total_ram_bytes = 32 * GIB;
        specs.gpu_name = Some("Test GPU".to_string());
        specs.gpu_vram_bytes = Some(8 * GIB);
        specs.npu_available = true;
        let limits_32g = compute_config_limits(&specs);
        assert_eq!(limits_32g.max_num_tokens, 32_768);
        assert_eq!(limits_32g.backends, vec!["cpu", "gpu", "npu"]);
        assert_eq!(limits_32g.per_backend["gpu"].max_num_tokens, 4_096);
        assert_eq!(limits_32g.per_backend["cpu"].max_num_tokens, 32_768);
    }

    #[test]
    fn litert_process_matcher_identifies_binary_and_uv_serve() {
        assert!(is_litert_process_name_or_cmd("litert-lm.exe", &[]));
        assert!(is_litert_process_name_or_cmd(
            "python.exe",
            &[
                "python.exe".to_string(),
                "-m".to_string(),
                "litert-lm".to_string(),
                "serve".to_string(),
            ]
        ));
        assert!(!is_litert_process_name_or_cmd(
            "python.exe",
            &["python.exe".to_string(), "app.py".to_string()]
        ));
    }

    #[test]
    fn runtime_metrics_serializes_none_safe_accelerators() {
        let mut sys = System::new_with_specifics(
            sysinfo::RefreshKind::nothing()
                .with_cpu(sysinfo::CpuRefreshKind::nothing().with_cpu_usage())
                .with_memory(sysinfo::MemoryRefreshKind::everything()),
        );
        let metrics = collect_runtime_metrics(
            &mut sys,
            None,
            EngineStatus::default(),
            ProxyStatus::default(),
            DuckdbStatus::default(),
            Some("gemma-4-E2B-it".to_string()),
            Some(8 * GIB),
        );
        assert_eq!(metrics.active_model.as_deref(), Some("gemma-4-E2B-it"));
        assert!(metrics.process_cpu_pct.is_none());
        assert!(metrics.process_ram_bytes.is_none());
        assert!(metrics.gpu_util_pct.is_none());
        assert_eq!(metrics.gpu_vram_total_bytes, Some(8 * GIB));
        assert!(metrics.npu_active.is_none());

        let json = serde_json::to_string(&metrics).expect("RuntimeMetrics must serialize");
        assert!(json.contains("\"active_model\":\"gemma-4-E2B-it\""));
    }
}
