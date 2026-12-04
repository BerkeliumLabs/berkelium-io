use std::collections::VecDeque;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::events::ServerEvent;
use crate::process::{CommandOutput, CommandRunner, TokioCommandRunner};
use crate::state::AppState;

const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
const LOG_TAIL_LIMIT: usize = 40;
pub const MIN_LITERT_VERSION: (u64, u64, u64) = (0, 20, 0);
pub const MIN_PYTHON_VERSION: (u64, u64) = (3, 11);

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrerequisiteStatus {
    pub uv_ok: bool,
    pub uv_version: Option<String>,
    pub python_ok: bool,
    pub python_version: Option<String>,
    pub litert_ok: bool,
    pub litert_version: Option<String>,
    pub missing_tier: Option<u8>,
    pub all_satisfied: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum BootstrapTierState {
    Pending,
    Running,
    Done,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BootstrapEvent {
    pub tier: u8,
    pub state: BootstrapTierState,
    pub line: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum BootstrapResult {
    Success,
    ConsentRequired,
    AlreadyRunning,
    Failed {
        tier: u8,
        message: String,
        log_tail: Vec<String>,
        manual_steps: Vec<String>,
    },
}

pub fn parse_python_version(version: &str) -> Option<(u64, u64)> {
    let start = version.find(|character: char| character.is_ascii_digit())?;
    let mut parts = version[start..].split_whitespace().next()?.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    Some((major, minor))
}

pub fn parse_litert_version(version: &str) -> Option<(u64, u64, u64)> {
    let start = version.find(|character: char| character.is_ascii_digit())?;
    let token = version[start..].split_whitespace().next()?;
    let mut parts = token.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch_raw = parts.next().unwrap_or("0");
    let patch_digits: String = patch_raw
        .chars()
        .take_while(|ch| ch.is_ascii_digit())
        .collect();
    let patch = if patch_digits.is_empty() {
        0
    } else {
        patch_digits.parse().ok()?
    };
    Some((major, minor, patch))
}

pub fn compute_missing_tier(uv_ok: bool, python_ok: bool, litert_ok: bool) -> Option<u8> {
    if !uv_ok {
        Some(1)
    } else if !python_ok {
        Some(2)
    } else if !litert_ok {
        Some(3)
    } else {
        None
    }
}

pub fn candidate_tool_paths(name: &str) -> Vec<String> {
    let mut candidates = vec![name.to_string()];

    #[cfg(windows)]
    let exe_name = format!("{name}.exe");
    #[cfg(not(windows))]
    let exe_name = name.to_string();

    if let Some(home) = dirs::home_dir() {
        let local_bin = home.join(".local").join("bin").join(&exe_name);
        candidates.push(local_bin.to_string_lossy().into_owned());

        let cargo_bin = home.join(".cargo").join("bin").join(&exe_name);
        candidates.push(cargo_bin.to_string_lossy().into_owned());
    }

    #[cfg(windows)]
    if let Some(local_app_data) = dirs::data_local_dir() {
        let uv_bin = local_app_data.join("uv").join("bin").join(&exe_name);
        candidates.push(uv_bin.to_string_lossy().into_owned());
    }

    #[cfg(windows)]
    if name == "litert-lm" {
        if let Some(roaming) = dirs::data_dir() {
            let tool_bin = roaming
                .join("uv")
                .join("tools")
                .join("litert-lm")
                .join("Scripts")
                .join(&exe_name);
            candidates.push(tool_bin.to_string_lossy().into_owned());
        }
    }

    candidates
}

pub fn manual_steps_for_tier(tier: u8) -> Vec<String> {
    match tier {
        1 => {
            #[cfg(windows)]
            {
                vec![
                    "Open PowerShell and install uv:".to_string(),
                    "irm https://astral.sh/uv/install.ps1 | iex".to_string(),
                    "Ensure %USERPROFILE%\\.local\\bin is accessible, then click Re-check."
                        .to_string(),
                ]
            }
            #[cfg(not(windows))]
            {
                vec![
                    "Open your terminal and install uv:".to_string(),
                    "curl -LsSf https://astral.sh/uv/install.sh | sh".to_string(),
                    "Ensure ~/.local/bin is in your PATH, then click Re-check.".to_string(),
                ]
            }
        }
        2 => vec![
            "Install Python 3.11 or newer using uv:".to_string(),
            "uv python install 3.11".to_string(),
            "Or install Python >= 3.11 from https://www.python.org/downloads/, then click Re-check."
                .to_string(),
        ],
        _ => vec![
            "Install the LiteRT-LM CLI using uv:".to_string(),
            "uv tool install --python 3.11 litert-lm".to_string(),
            "Verify `litert-lm --version` succeeds, then click Re-check.".to_string(),
        ],
    }
}

fn first_non_empty_line(output: &CommandOutput) -> Option<String> {
    output
        .stdout
        .lines()
        .chain(output.stderr.lines())
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(ToString::to_string)
}

async fn resolve_tool(
    runner: &dyn CommandRunner,
    name: &str,
    version_args: &[&str],
    state: Option<&AppState>,
) -> Option<(String, String)> {
    if let Some(app_state) = state {
        let cached = app_state
            .resolved_tools
            .lock()
            .expect("resolved tools lock poisoned")
            .get(name)
            .map(|p| p.to_string_lossy().into_owned());
        if let Some(path) = cached {
            if let Ok(out) = runner.run_capture(&path, version_args, PROBE_TIMEOUT).await {
                if out.success {
                    return Some((
                        path,
                        first_non_empty_line(&out).unwrap_or_else(|| "installed".to_string()),
                    ));
                }
            }
        }
    }

    for candidate in candidate_tool_paths(name) {
        if candidate != name && !PathBuf::from(&candidate).exists() {
            continue;
        }
        if let Ok(out) = runner
            .run_capture(&candidate, version_args, PROBE_TIMEOUT)
            .await
        {
            if out.success {
                if let Some(app_state) = state {
                    app_state
                        .resolved_tools
                        .lock()
                        .expect("resolved tools lock poisoned")
                        .insert(name.to_string(), PathBuf::from(&candidate));
                }
                return Some((
                    candidate,
                    first_non_empty_line(&out).unwrap_or_else(|| "installed".to_string()),
                ));
            }
        }
    }

    None
}

async fn probe_python(
    runner: &dyn CommandRunner,
    uv_program: Option<&str>,
) -> Option<String> {
    let candidates: Vec<(&str, &[&str])> = if cfg!(windows) {
        vec![
            ("python", &["--version"]),
            ("python3", &["--version"]),
            ("py", &["-3", "--version"]),
        ]
    } else {
        vec![("python3", &["--version"]), ("python", &["--version"])]
    };

    for (prog, args) in candidates {
        if let Ok(out) = runner.run_capture(prog, args, PROBE_TIMEOUT).await {
            if out.success {
                if let Some(line) = first_non_empty_line(&out) {
                    if parse_python_version(&line).is_some_and(|v| v >= MIN_PYTHON_VERSION) {
                        return Some(line);
                    }
                }
            }
        }
    }

    if let Some(uv) = uv_program {
        if let Ok(out) = runner
            .run_capture(uv, &["python", "find", ">=3.11"], PROBE_TIMEOUT)
            .await
        {
            if out.success {
                if let Some(python_path) = first_non_empty_line(&out) {
                    if let Ok(ver_out) = runner
                        .run_capture(&python_path, &["--version"], PROBE_TIMEOUT)
                        .await
                    {
                        if ver_out.success {
                            if let Some(line) = first_non_empty_line(&ver_out) {
                                if parse_python_version(&line)
                                    .is_some_and(|v| v >= MIN_PYTHON_VERSION)
                                {
                                    return Some(line);
                                }
                            }
                        }
                    }
                    return Some("Python >= 3.11 (uv)".to_string());
                }
            }
        }
    }

    None
}

pub async fn check_prerequisites_with_runner(
    runner: &dyn CommandRunner,
    state: Option<&AppState>,
) -> PrerequisiteStatus {
    let uv_res = resolve_tool(runner, "uv", &["--version"], state).await;
    let uv_program = uv_res.as_ref().map(|(p, _)| p.clone());
    let uv_version = uv_res.map(|(_, v)| v);
    let uv_ok = uv_version.is_some();

    let (python_version, litert_res) = tokio::join!(
        probe_python(runner, uv_program.as_deref()),
        resolve_tool(runner, "litert-lm", &["--version"], state)
    );

    let python_ok = python_version.is_some();
    let litert_version = litert_res.map(|(_, v)| v);
    let litert_ok = litert_version
        .as_deref()
        .and_then(parse_litert_version)
        .is_some_and(|v| v >= MIN_LITERT_VERSION);

    let missing_tier = compute_missing_tier(uv_ok, python_ok, litert_ok);

    PrerequisiteStatus {
        uv_ok,
        uv_version,
        python_ok,
        python_version,
        litert_ok,
        litert_version,
        missing_tier,
        all_satisfied: missing_tier.is_none(),
    }
}

fn push_tail(tail: &mut VecDeque<String>, line: String) {
    if tail.len() == LOG_TAIL_LIMIT {
        tail.pop_front();
    }
    tail.push_back(line);
}

async fn run_tier_install(
    runner: &dyn CommandRunner,
    tier: u8,
    program: &str,
    args: &[&str],
    emit: &mut (dyn FnMut(BootstrapEvent) + Send),
) -> Result<(), BootstrapResult> {
    emit(BootstrapEvent {
        tier,
        state: BootstrapTierState::Running,
        line: Some(format!("Running: {program} {}", args.join(" "))),
    });

    let mut tail = VecDeque::with_capacity(LOG_TAIL_LIMIT);
    let mut forwarded = Vec::new();

    let result = runner
        .run_streaming(
            program,
            args,
            Box::new(|line| {
                forwarded.push(line);
            }),
        )
        .await;

    for line in forwarded {
        push_tail(&mut tail, line.clone());
        emit(BootstrapEvent {
            tier,
            state: BootstrapTierState::Running,
            line: Some(line),
        });
    }

    match result {
        Ok(out) if out.success => {
            emit(BootstrapEvent {
                tier,
                state: BootstrapTierState::Done,
                line: None,
            });
            Ok(())
        }
        Ok(out) => {
            if tail.is_empty() {
                for line in out.stderr.lines().chain(out.stdout.lines()) {
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        push_tail(&mut tail, trimmed.to_string());
                    }
                }
            }
            let message = format!(
                "Tier {tier} installation exited with code {}",
                out.status_code
                    .map(|c| c.to_string())
                    .unwrap_or_else(|| "unknown".to_string())
            );
            emit(BootstrapEvent {
                tier,
                state: BootstrapTierState::Failed,
                line: Some(message.clone()),
            });
            Err(BootstrapResult::Failed {
                tier,
                message,
                log_tail: tail.into_iter().collect(),
                manual_steps: manual_steps_for_tier(tier),
            })
        }
        Err(err) => {
            push_tail(&mut tail, err.clone());
            emit(BootstrapEvent {
                tier,
                state: BootstrapTierState::Failed,
                line: Some(err.clone()),
            });
            Err(BootstrapResult::Failed {
                tier,
                message: err,
                log_tail: tail.into_iter().collect(),
                manual_steps: manual_steps_for_tier(tier),
            })
        }
    }
}

pub async fn bootstrap_prerequisites_with_runner(
    runner: &dyn CommandRunner,
    state: &AppState,
    uv_install_consent: bool,
    emit: &mut (dyn FnMut(BootstrapEvent) + Send),
) -> BootstrapResult {
    let Ok(_guard) = state.install_lock.try_lock() else {
        return BootstrapResult::AlreadyRunning;
    };

    let mut status = check_prerequisites_with_runner(runner, Some(state)).await;
    if status.all_satisfied {
        return BootstrapResult::Success;
    }

    if !status.uv_ok {
        if !uv_install_consent {
            return BootstrapResult::ConsentRequired;
        }

        #[cfg(windows)]
        let tier1_res = run_tier_install(
            runner,
            1,
            "powershell",
            &[
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "irm https://astral.sh/uv/install.ps1 | iex",
            ],
            emit,
        )
        .await;

        #[cfg(not(windows))]
        let tier1_res = run_tier_install(
            runner,
            1,
            "sh",
            &["-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"],
            emit,
        )
        .await;

        if let Err(failed) = tier1_res {
            return failed;
        }

        status = check_prerequisites_with_runner(runner, Some(state)).await;
        if !status.uv_ok {
            return BootstrapResult::Failed {
                tier: 1,
                message: "uv installation finished, but the uv binary could not be detected."
                    .to_string(),
                log_tail: vec![],
                manual_steps: manual_steps_for_tier(1),
            };
        }
    }

    let uv_program = state
        .resolved_tools
        .lock()
        .expect("resolved tools lock poisoned")
        .get("uv")
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| "uv".to_string());

    if !status.python_ok {
        if let Err(failed) =
            run_tier_install(runner, 2, &uv_program, &["python", "install", "3.11"], emit).await
        {
            return failed;
        }
        status = check_prerequisites_with_runner(runner, Some(state)).await;
    }

    if !status.litert_ok {
        if let Err(failed) = run_tier_install(
            runner,
            3,
            &uv_program,
            &["tool", "install", "--upgrade", "--python", "3.11", "litert-lm"],
            emit,
        )
        .await
        {
            return failed;
        }
        status = check_prerequisites_with_runner(runner, Some(state)).await;
    }

    if status.all_satisfied {
        BootstrapResult::Success
    } else {
        let tier = status.missing_tier.unwrap_or(3);
        BootstrapResult::Failed {
            tier,
            message: format!("Prerequisite verification failed after tier {tier} installation."),
            log_tail: vec![],
            manual_steps: manual_steps_for_tier(tier),
        }
    }
}

pub async fn check_prerequisites(state: &AppState) -> Result<PrerequisiteStatus, String> {
    let runner = TokioCommandRunner;
    Ok(check_prerequisites_with_runner(&runner, Some(state)).await)
}

pub async fn bootstrap_prerequisites(
    state: &AppState,
    uv_install_consent: bool,
) -> Result<BootstrapResult, String> {
    let runner = TokioCommandRunner;
    let mut emit = |event: BootstrapEvent| {
        state.events.emit(ServerEvent::Bootstrap(event));
    };
    Ok(bootstrap_prerequisites_with_runner(
        &runner,
        state,
        uv_install_consent,
        &mut emit,
    )
    .await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::process::BoxFuture;
    use std::sync::Mutex as StdMutex;

    struct MockRunner {
        responses: StdMutex<Vec<(String, Result<CommandOutput, String>)>>,
    }

    impl MockRunner {
        fn new(responses: Vec<(&str, Result<CommandOutput, String>)>) -> Self {
            Self {
                responses: StdMutex::new(
                    responses
                        .into_iter()
                        .map(|(k, v)| (k.to_string(), v))
                        .collect(),
                ),
            }
        }

        fn next_for(&self, program: &str) -> Result<CommandOutput, String> {
            let mut guard = self.responses.lock().unwrap();
            if let Some(pos) = guard.iter().position(|(p, _)| p == program) {
                return guard.remove(pos).1;
            }
            Err(format!("mock: unexpected call to {program}"))
        }
    }

    impl CommandRunner for MockRunner {
        fn run_capture<'a>(
            &'a self,
            program: &'a str,
            _args: &'a [&'a str],
            _timeout: Duration,
        ) -> BoxFuture<'a, Result<CommandOutput, String>> {
            Box::pin(async move { self.next_for(program) })
        }

        fn run_streaming<'a>(
            &'a self,
            program: &'a str,
            _args: &'a [&'a str],
            mut on_line: Box<dyn FnMut(String) + Send + 'a>,
        ) -> BoxFuture<'a, Result<CommandOutput, String>> {
            Box::pin(async move {
                let res = self.next_for(program);
                if let Ok(ref out) = res {
                    for line in out.stdout.lines().chain(out.stderr.lines()) {
                        on_line(line.to_string());
                    }
                }
                res
            })
        }
    }

    fn ok_output(stdout: &str) -> CommandOutput {
        CommandOutput {
            status_code: Some(0),
            success: true,
            stdout: stdout.to_string(),
            stderr: String::new(),
        }
    }

    fn fail_output(code: i32, stderr: &str) -> CommandOutput {
        CommandOutput {
            status_code: Some(code),
            success: false,
            stdout: String::new(),
            stderr: stderr.to_string(),
        }
    }

    #[test]
    fn python_version_must_be_at_least_3_11() {
        assert!(parse_python_version("Python 3.11.0").is_some_and(|v| v >= MIN_PYTHON_VERSION));
        assert!(parse_python_version("Python 3.12.1").is_some_and(|v| v >= MIN_PYTHON_VERSION));
        assert!(parse_python_version("Python 3.10.14").is_some_and(|v| v < MIN_PYTHON_VERSION));
        assert!(parse_python_version("Python 3.9.19").is_some_and(|v| v < MIN_PYTHON_VERSION));
        assert_eq!(parse_python_version("not a version"), None);
    }

    #[tokio::test]
    async fn check_prerequisites_rejects_python_3_10() {
        let runner = MockRunner::new(vec![
            ("uv", Ok(ok_output("uv 0.5.0"))),
            ("python", Ok(ok_output("Python 3.10.14"))),
            ("litert-lm", Ok(ok_output("litert-lm, version 0.20.0"))),
        ]);

        let status = check_prerequisites_with_runner(&runner, None).await;
        assert!(status.uv_ok);
        assert!(!status.python_ok);
        assert!(status.litert_ok);
        assert_eq!(status.missing_tier, Some(2));
        assert!(!status.all_satisfied);
    }

    #[test]
    fn litert_version_must_be_at_least_0_20_0() {
        assert_eq!(parse_litert_version("litert-lm, version 0.20.0"), Some((0, 20, 0)));
        assert_eq!(parse_litert_version("litert-lm, version 0.14.0"), Some((0, 14, 0)));
        assert!(parse_litert_version("litert-lm, version 0.20.0").is_some_and(|v| v >= MIN_LITERT_VERSION));
        assert!(parse_litert_version("litert-lm, version 0.14.0").is_some_and(|v| v < MIN_LITERT_VERSION));
        assert_eq!(parse_litert_version("unknown"), None);
    }

    #[tokio::test]
    async fn check_prerequisites_rejects_old_litert_version() {
        let runner = MockRunner::new(vec![
            ("uv", Ok(ok_output("uv 0.5.0"))),
            ("python", Ok(ok_output("Python 3.11.9"))),
            ("litert-lm", Ok(ok_output("litert-lm, version 0.14.0"))),
        ]);

        let status = check_prerequisites_with_runner(&runner, None).await;
        assert!(status.uv_ok);
        assert!(status.python_ok);
        assert!(!status.litert_ok);
        assert_eq!(status.missing_tier, Some(3));
        assert!(!status.all_satisfied);
    }

    #[test]
    fn missing_tier_follows_dependency_order() {
        assert_eq!(compute_missing_tier(false, true, true), Some(1));
        assert_eq!(compute_missing_tier(true, false, true), Some(2));
        assert_eq!(compute_missing_tier(true, true, false), Some(3));
        assert_eq!(compute_missing_tier(true, true, true), None);
    }

    #[test]
    fn candidate_paths_always_include_bare_name() {
        let paths = candidate_tool_paths("uv");
        assert_eq!(paths.first().map(String::as_str), Some("uv"));
        assert!(paths.len() >= 2);
    }

    #[tokio::test]
    async fn bootstrap_refuses_remote_uv_install_without_consent() {
        let runner = MockRunner::new(vec![]);
        let state = AppState::default();
        let mut events = Vec::new();

        let res = bootstrap_prerequisites_with_runner(&runner, &state, false, &mut |ev| {
            events.push(ev);
        })
        .await;

        assert_eq!(res, BootstrapResult::ConsentRequired);
        assert!(events.is_empty());
    }

    #[tokio::test]
    async fn bootstrap_returns_failed_with_log_tail_and_manual_steps_on_nonzero_exit() {
        let runner = MockRunner::new(vec![
            ("uv", Ok(ok_output("uv 0.5.0"))),
            ("python", Ok(ok_output("Python 3.11.9"))),
            ("litert-lm", Err("not found".to_string())),
            (
                "uv",
                Ok(fail_output(1, "error: Failed to fetch litert-lm from PyPI")),
            ),
        ]);
        let state = AppState::default();
        let mut events = Vec::new();

        let res = bootstrap_prerequisites_with_runner(&runner, &state, true, &mut |ev| {
            events.push(ev);
        })
        .await;

        match res {
            BootstrapResult::Failed {
                tier,
                log_tail,
                manual_steps,
                ..
            } => {
                assert_eq!(tier, 3);
                assert!(log_tail
                    .iter()
                    .any(|line| line.contains("Failed to fetch litert-lm")));
                assert!(!manual_steps.is_empty());
            }
            other => panic!("expected Failed, got {other:?}"),
        }
    }
}
