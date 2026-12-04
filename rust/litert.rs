use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};

use crate::logs::LogSource;
use crate::paths::AppPaths;
use crate::process::hidden_tokio_command;
use crate::secrets::{get_hf_token, redact_secret};
use crate::settings::startup_hash_from_active;
use crate::state::{AppState, EngineLifecycleState, EngineOrigin, EngineStatus};

const HEALTH_PROBE_TIMEOUT: Duration = Duration::from_secs(1);
const ENGINE_READY_TIMEOUT: Duration = Duration::from_secs(30);
const ENGINE_POLL_INTERVAL: Duration = Duration::from_millis(250);

/// Resolves the `litert-lm` executable path from `AppState::resolved_tools`,
/// falling back to `"litert-lm"` on `PATH`.
pub fn resolve_litert_bin(state: &AppState) -> String {
    state
        .resolved_tools
        .lock()
        .expect("resolved tools lock poisoned")
        .get("litert-lm")
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "litert-lm".to_string())
}

/// Probes `http://127.0.0.1:<port>/v1/models` with a 1-second timeout.
pub async fn probe_engine_health(port: u16) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(HEALTH_PROBE_TIMEOUT)
        .build()
    else {
        return false;
    };

    let url = format!("http://127.0.0.1:{port}/v1/models");
    matches!(client.get(&url).send().await, Ok(resp) if resp.status().is_success())
}

pub fn build_serve_args(port: u16, config_path: Option<&str>) -> Vec<String> {
    let mut args = vec!["serve".to_string()];
    if let Some(path) = config_path {
        args.push("--config".to_string());
        args.push(path.to_string());
    }
    args.extend([
        "--host".to_string(),
        "127.0.0.1".to_string(),
        "--port".to_string(),
        port.to_string(),
        "--verbose".to_string(),
    ]);
    args
}

fn spawn_log_pump(
    state: Arc<AppState>,
    stream_name: &'static str,
    reader: impl tokio::io::AsyncRead + Unpin + Send + 'static,
    secret_to_redact: Option<String>,
) {
    tokio::spawn(async move {
        let mut lines = BufReader::new(reader).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let redacted = redact_secret(&line, secret_to_redact.as_deref());
            state.ingest_log(LogSource::Serve, stream_name, redacted);
        }
    });
}

fn recent_error_tail(state: &AppState) -> Option<String> {
    let logs = state.logs.lock().expect("log buffer lock poisoned");
    let tail: Vec<&str> = logs
        .iter()
        .rev()
        .filter(|entry| entry.stream == "stderr")
        .take(5)
        .map(|entry| entry.line.as_str())
        .collect();
    if tail.is_empty() {
        None
    } else {
        Some(tail.into_iter().rev().collect::<Vec<_>>().join(" | "))
    }
}

/// Pure attach-decision helper for unit testing without spawning a real server.
pub async fn evaluate_existing_engine<F, Fut>(state: &AppState, port: u16, probe: F) -> bool
where
    F: FnOnce(u16) -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    state.set_engine_status(EngineStatus {
        state: EngineLifecycleState::Starting,
        origin: EngineOrigin::None,
        port,
        error: None,
    });

    if probe(port).await {
        state.set_engine_status(EngineStatus {
            state: EngineLifecycleState::AttachedExternal,
            origin: EngineOrigin::External,
            port,
            error: None,
        });
        return true;
    }

    false
}

/// Ensures `litert-lm serve` is reachable on the configured internal port:
/// attaches if already healthy, otherwise spawns a managed child process and waits for health.
pub async fn ensure_engine_running(state: Arc<AppState>) -> Result<EngineStatus, String> {
    let _lifecycle_guard = state.engine_lifecycle_lock.lock().await;
    ensure_engine_running_inner(Arc::clone(&state)).await
}

async fn ensure_engine_running_inner(state: Arc<AppState>) -> Result<EngineStatus, String> {
    let port = state
        .active_config
        .lock()
        .expect("active config lock poisoned")
        .internal_serve_port;

    // Check if our managed child is already running and healthy.
    let has_live_child = {
        let mut child_guard = state
            .engine_child
            .lock()
            .expect("engine child lock poisoned");
        if let Some(child) = child_guard.as_mut() {
            if matches!(child.try_wait(), Ok(None)) {
                true
            } else {
                *child_guard = None;
                false
            }
        } else {
            false
        }
    };

    if has_live_child && probe_engine_health(port).await {
        let status = EngineStatus {
            state: EngineLifecycleState::Running,
            origin: EngineOrigin::Managed,
            port,
            error: None,
        };
        state.set_engine_status(status.clone());
        return Ok(status);
    }

    if evaluate_existing_engine(&state, port, probe_engine_health).await {
        return Ok(state.get_engine_status());
    }

    let litert_bin = resolve_litert_bin(&state);

    let config_path = AppPaths::resolve()
        .map(|p| p.litert_config_managed)
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().into_owned());
    let serve_args = build_serve_args(port, config_path.as_deref());
    let hf_token = get_hf_token(&state);

    let mut cmd = hidden_tokio_command(&litert_bin);
    cmd.args(&serve_args);
    if let Some(ref token) = hf_token {
        cmd.env("HF_TOKEN", token);
    }
    cmd.kill_on_drop(true);

    let mut child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) => {
            let status = EngineStatus {
                state: EngineLifecycleState::Error,
                origin: EngineOrigin::None,
                port,
                error: Some(format!("Failed to spawn `{litert_bin} serve`: {err}")),
            };
            state.set_engine_status(status.clone());
            return Ok(status);
        }
    };

    if let Some(stdout) = child.stdout.take() {
        spawn_log_pump(Arc::clone(&state), "stdout", stdout, hf_token.clone());
    }
    if let Some(stderr) = child.stderr.take() {
        spawn_log_pump(Arc::clone(&state), "stderr", stderr, hf_token);
    }

    {
        let mut child_guard = state
            .engine_child
            .lock()
            .expect("engine child lock poisoned");
        *child_guard = Some(child);
    }

    let deadline = tokio::time::Instant::now() + ENGINE_READY_TIMEOUT;
    loop {
        if probe_engine_health(port).await {
            let started_hash = {
                let active = state
                    .active_config
                    .lock()
                    .expect("active config lock poisoned");
                startup_hash_from_active(&active)
            };
            *state
                .started_config_hash
                .lock()
                .expect("started config hash lock poisoned") = Some(started_hash);

            let status = EngineStatus {
                state: EngineLifecycleState::Running,
                origin: EngineOrigin::Managed,
                port,
                error: None,
            };
            state.set_engine_status(status.clone());
            return Ok(status);
        }

        // Check if the child exited prematurely (e.g. port conflict with non-LiteRT process).
        let exited = {
            let mut child_guard = state
                .engine_child
                .lock()
                .expect("engine child lock poisoned");
            match child_guard.as_mut() {
                Some(child) => match child.try_wait() {
                    Ok(Some(exit_status)) => {
                        *child_guard = None;
                        Some(exit_status)
                    }
                    _ => None,
                },
                None => None,
            }
        };

        if let Some(exit_status) = exited {
            let tail = recent_error_tail(&state)
                .map(|t| format!(": {t}"))
                .unwrap_or_default();
            let status = EngineStatus {
                state: EngineLifecycleState::Error,
                origin: EngineOrigin::None,
                port,
                error: Some(format!(
                    "litert-lm serve exited prematurely (code {:?}, port {port} may be in use){tail}",
                    exit_status.code()
                )),
            };
            state.set_engine_status(status.clone());
            return Ok(status);
        }

        if tokio::time::Instant::now() >= deadline {
            shutdown_managed_engine(&state);
            let status = EngineStatus {
                state: EngineLifecycleState::Error,
                origin: EngineOrigin::None,
                port,
                error: Some(format!(
                    "Timed out waiting for litert-lm serve on 127.0.0.1:{port} to become healthy."
                )),
            };
            state.set_engine_status(status.clone());
            return Ok(status);
        }

        tokio::time::sleep(ENGINE_POLL_INTERVAL).await;
    }
}

pub fn get_engine_status(state: &AppState) -> EngineStatus {
    state.get_engine_status()
}

pub async fn restart_managed_engine(state: Arc<AppState>) -> Result<EngineStatus, String> {
    let _lifecycle_guard = state.engine_lifecycle_lock.lock().await;
    shutdown_managed_engine(&state);
    *state
        .started_config_hash
        .lock()
        .expect("started config hash lock poisoned") = None;
    ensure_engine_running_inner(Arc::clone(&state)).await
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum ExternalKillOutcome {
    Killed { pid: u32, old_port: u16 },
    NotRunning,
    Failed { reason: String },
}

#[cfg(any(target_os = "windows", test))]
pub fn parse_netstat_listening_pid(output: &str, port: u16) -> Option<u32> {
    let target_v4 = format!("127.0.0.1:{port}");
    let target_any_v4 = format!("0.0.0.0:{port}");
    let target_v6 = format!("[::1]:{port}");
    let target_any_v6 = format!("[::]:{port}");

    for line in output.lines() {
        let cols: Vec<&str> = line.split_whitespace().collect();
        if cols.len() < 5 || !cols[0].eq_ignore_ascii_case("TCP") {
            continue;
        }
        let local_addr = cols[1];
        let state = cols[3];
        if !state.eq_ignore_ascii_case("LISTENING") {
            continue;
        }
        if local_addr == target_v4
            || local_addr == target_any_v4
            || local_addr == target_v6
            || local_addr == target_any_v6
        {
            if let Ok(pid) = cols[4].parse::<u32>() {
                return Some(pid);
            }
        }
    }
    None
}

pub fn is_litert_process(name: &str, cmdline: &[String]) -> bool {
    let lower_name = name.to_ascii_lowercase();
    if lower_name.contains("litert-lm") || lower_name.contains("litert_lm") {
        return true;
    }
    let is_runner = lower_name.contains("python") || lower_name == "uv" || lower_name == "uv.exe";
    if is_runner {
        return cmdline.iter().any(|arg| {
            let a = arg.to_ascii_lowercase();
            a.contains("litert-lm") || a.contains("litert_lm")
        });
    }
    false
}

async fn find_listening_pid(port: u16) -> Option<u32> {
    #[cfg(target_os = "windows")]
    {
        let out = hidden_tokio_command("netstat")
            .args(["-ano", "-p", "TCP"])
            .output()
            .await
            .ok()?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        parse_netstat_listening_pid(&stdout, port)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let out = hidden_tokio_command("lsof")
            .args(["-ti", &format!("tcp:{port}"), "-sTCP:LISTEN"])
            .output()
            .await
            .ok()?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        stdout
            .lines()
            .next()
            .and_then(|l| l.trim().parse::<u32>().ok())
    }
}

pub fn terminate_external_engine_with<F, K>(
    old_port: u16,
    find_pid: F,
    inspect_and_kill: K,
) -> ExternalKillOutcome
where
    F: FnOnce(u16) -> Option<u32>,
    K: FnOnce(u32) -> Result<(), String>,
{
    let Some(pid) = find_pid(old_port) else {
        return ExternalKillOutcome::NotRunning;
    };
    match inspect_and_kill(pid) {
        Ok(()) => ExternalKillOutcome::Killed { pid, old_port },
        Err(reason) => ExternalKillOutcome::Failed { reason },
    }
}

/// Identifies and terminates an externally attached `litert-lm` process listening on `old_port`.
/// Never kills unrecognized processes.
pub async fn terminate_external_engine(old_port: u16) -> ExternalKillOutcome {
    let pid = find_listening_pid(old_port).await;
    let outcome = terminate_external_engine_with(
        old_port,
        |_| pid,
        |pid| {
            let mut sys = sysinfo::System::new();
            let sys_pid = sysinfo::Pid::from_u32(pid);
            sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[sys_pid]), true);
            let Some(proc_info) = sys.process(sys_pid) else {
                return Err(format!("unrecognized process (PID {pid} not found)"));
            };
            let name = proc_info.name().to_string_lossy().into_owned();
            let cmd: Vec<String> = proc_info
                .cmd()
                .iter()
                .map(|s| s.to_string_lossy().into_owned())
                .collect();
            if !is_litert_process(&name, &cmd) {
                return Err(format!(
                    "unrecognized process `{name}` (PID {pid}) on port {old_port}; left running"
                ));
            }
            if !proc_info.kill() {
                return Err(format!(
                    "failed to stop external litert-lm process (PID {pid}) due to permissions"
                ));
            }
            Ok(())
        },
    );

    if matches!(outcome, ExternalKillOutcome::Killed { .. }) {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
        while tokio::time::Instant::now() < deadline {
            if std::net::TcpListener::bind(("127.0.0.1", old_port)).is_ok() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    outcome
}

/// Terminates only the `litert-lm serve` child process tree spawned by Berkelium IO.
/// Externally attached instances are never touched because `engine_child` is `None`.
pub fn shutdown_managed_engine(state: &AppState) {
    let mut child_guard = state
        .engine_child
        .lock()
        .expect("engine child lock poisoned");
    if let Some(mut child) = child_guard.take() {
        if let Some(pid) = child.id() {
            crate::process::kill_process_tree_by_pid(pid);
        }
        let _ = child.start_kill();
        let _ = child.try_wait();
    }
    let current = state.get_engine_status();
    if current.origin == EngineOrigin::Managed {
        state.set_engine_status(EngineStatus {
            state: EngineLifecycleState::Stopped,
            origin: EngineOrigin::None,
            port: current.port,
            error: None,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn attaches_when_external_server_is_healthy() {
        let state = AppState::default();
        let attached = evaluate_existing_engine(&state, 19379, |_| async { true }).await;

        assert!(attached);
        let status = state.get_engine_status();
        assert_eq!(status.state, EngineLifecycleState::AttachedExternal);
        assert_eq!(status.origin, EngineOrigin::External);
        assert_eq!(status.port, 19379);
    }

    #[tokio::test]
    async fn stays_starting_when_no_external_server_answers() {
        let state = AppState::default();
        let attached = evaluate_existing_engine(&state, 19379, |_| async { false }).await;

        assert!(!attached);
        let status = state.get_engine_status();
        assert_eq!(status.state, EngineLifecycleState::Starting);
        assert_eq!(status.origin, EngineOrigin::None);
    }

    #[test]
    fn shutdown_does_not_alter_external_attachment() {
        let state = AppState::default();
        state.set_engine_status(EngineStatus {
            state: EngineLifecycleState::AttachedExternal,
            origin: EngineOrigin::External,
            port: 19379,
            error: None,
        });

        shutdown_managed_engine(&state);

        let status = state.get_engine_status();
        assert_eq!(status.state, EngineLifecycleState::AttachedExternal);
        assert_eq!(status.origin, EngineOrigin::External);
    }

    #[test]
    fn build_serve_args_includes_config_when_provided() {
        let with_cfg = build_serve_args(19379, Some("C:\\data\\config.json"));
        assert_eq!(
            with_cfg,
            vec![
                "serve",
                "--config",
                "C:\\data\\config.json",
                "--host",
                "127.0.0.1",
                "--port",
                "19379",
                "--verbose",
            ]
        );

        let without_cfg = build_serve_args(19379, None);
        assert!(!without_cfg.contains(&"--config".to_string()));
    }

    #[test]
    fn parses_netstat_pid_and_validates_litert_identity() {
        let sample = "\
  Proto  Local Address          Foreign Address        State           PID
  TCP    127.0.0.1:19379        0.0.0.0:0              LISTENING       4242
  TCP    127.0.0.1:19379        127.0.0.1:55110        ESTABLISHED     4242
  TCP    127.0.0.1:193790       0.0.0.0:0              LISTENING       9999
";
        assert_eq!(parse_netstat_listening_pid(sample, 19379), Some(4242));
        assert_eq!(parse_netstat_listening_pid(sample, 19380), None);

        assert!(is_litert_process("litert-lm.exe", &[]));
        assert!(is_litert_process(
            "python.exe",
            &["python.exe".into(), "-m".into(), "litert_lm.serve".into()]
        ));
        assert!(!is_litert_process("nginx.exe", &[]));
        assert!(!is_litert_process(
            "python.exe",
            &["python.exe".into(), "-m".into(), "http.server".into()]
        ));
    }

    #[test]
    fn terminate_external_engine_with_handles_all_outcomes() {
        let killed = terminate_external_engine_with(19379, |_| Some(4242), |_| Ok(()));
        assert_eq!(
            killed,
            ExternalKillOutcome::Killed {
                pid: 4242,
                old_port: 19379
            }
        );

        let not_running = terminate_external_engine_with(19379, |_| None, |_| Ok(()));
        assert_eq!(not_running, ExternalKillOutcome::NotRunning);

        let unrecognized = terminate_external_engine_with(
            19379,
            |_| Some(777),
            |_| Err("unrecognized process".to_string()),
        );
        assert_eq!(
            unrecognized,
            ExternalKillOutcome::Failed {
                reason: "unrecognized process".to_string()
            }
        );
    }

    #[tokio::test]
    async fn shutdown_kills_managed_child_process_tree() {
        #[cfg(windows)]
        let mut cmd = {
            let mut c = hidden_tokio_command("cmd");
            c.args(["/C", "ping", "-n", "30", "127.0.0.1"]);
            c
        };
        #[cfg(not(windows))]
        let mut cmd = {
            let mut c = hidden_tokio_command("sleep");
            c.arg("30");
            c
        };

        let child = cmd.spawn().expect("failed to spawn test child");
        let pid = child.id().expect("spawned child must have a PID");

        let state = AppState::default();
        *state.engine_child.lock().expect("engine child lock poisoned") = Some(child);
        state.set_engine_status(EngineStatus {
            state: EngineLifecycleState::Running,
            origin: EngineOrigin::Managed,
            port: 19379,
            error: None,
        });

        shutdown_managed_engine(&state);

        assert!(state
            .engine_child
            .lock()
            .expect("engine child lock poisoned")
            .is_none());
        let status = state.get_engine_status();
        assert_eq!(status.state, EngineLifecycleState::Stopped);
        assert_eq!(status.origin, EngineOrigin::None);

        let mut sys = sysinfo::System::new();
        let mut still_alive = true;
        for _ in 0..20 {
            sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
            if sys.process(sysinfo::Pid::from_u32(pid)).is_none() {
                still_alive = false;
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(
            !still_alive,
            "managed child process {pid} should be terminated after shutdown"
        );
    }
}
