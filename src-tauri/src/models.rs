use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;

use crate::litert::resolve_litert_bin;
use crate::logs::LogSource;
use crate::process::{hidden_tokio_command, CommandRunner, TokioCommandRunner};
use crate::secrets::{get_hf_token, redact_secret};
use crate::state::{
    ActiveModelJobHandle, AppState, EngineLifecycleState, ModelJobKind, ModelJobState,
    ModelJobStatus,
};

const LIST_TIMEOUT: Duration = Duration::from_secs(15);
const DELETE_TIMEOUT: Duration = Duration::from_secs(30);
const API_MODELS_TIMEOUT: Duration = Duration::from_secs(2);
const HF_API_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_JOB_LOG_LINES: usize = 500;

pub const EVENT_MODEL_PROGRESS: &str = "model:progress";
pub const EVENT_MODEL_COMPLETE: &str = "model:complete";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ModelCapability {
    Chat,
    Embedding,
    Multimodal,
    Unknown,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ModelSource {
    Cli,
    Api,
    Both,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelInfo {
    pub id: String,
    pub name: String,
    pub size: Option<String>,
    pub modified: Option<String>,
    pub capability: ModelCapability,
    pub backend: Option<String>,
    pub source: ModelSource,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ModelListResult {
    pub models_dir: Option<String>,
    pub models: Vec<ModelInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelProgressEvent {
    pub job_id: String,
    pub kind: ModelJobKind,
    pub progress_pct: Option<f32>,
    pub line: String,
}

#[derive(Debug, Deserialize)]
struct ApiModelsResponse {
    data: Option<Vec<ApiModelEntry>>,
}

#[derive(Debug, Deserialize)]
struct ApiModelEntry {
    id: String,
}

#[derive(Debug, Deserialize)]
struct HfModelSibling {
    rfilename: String,
}

#[derive(Debug, Deserialize)]
struct HfModelResponse {
    siblings: Option<Vec<HfModelSibling>>,
}

/// Classifies a model's primary capability from its identifier or name.
pub fn infer_model_capability(id: &str) -> ModelCapability {
    let lower = id.to_ascii_lowercase();
    if lower.contains("embed") {
        return ModelCapability::Embedding;
    }
    if lower.contains("gemma-4")
        || lower.contains("multimodal")
        || lower.contains("vision")
        || lower.contains("-vl")
        || lower.contains("omni")
    {
        return ModelCapability::Multimodal;
    }
    if lower.contains("gemma")
        || lower.contains("llama")
        || lower.contains("qwen")
        || lower.contains("phi")
        || lower.contains("mistral")
        || lower.contains("-it")
        || lower.contains("chat")
        || lower.contains("instruct")
    {
        return ModelCapability::Chat;
    }
    ModelCapability::Unknown
}

fn is_cli_preamble_noise(trimmed: &str) -> bool {
    if trimmed.is_empty() {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    lower.starts_with("warning:")
        || lower.contains("futurewarning:")
        || lower.contains("userwarning:")
        || lower.contains("deprecationwarning:")
        || lower.starts_with("import litert_lm")
        || lower.starts_with("from litert_lm")
        || lower.starts_with("no models")
        || trimmed.chars().all(|c| c == '-' || c == '=' || c == '─')
}

fn split_table_columns(line: &str) -> Vec<String> {
    let mut cols = Vec::new();
    let mut current = String::new();
    let mut space_run = 0usize;

    for ch in line.chars() {
        if ch == ' ' || ch == '\t' {
            space_run += 1;
            if space_run >= 2 && !current.is_empty() {
                cols.push(current.trim().to_string());
                current.clear();
            }
        } else {
            if space_run == 1 && !current.is_empty() {
                current.push(' ');
            }
            space_run = 0;
            current.push(ch);
        }
    }

    if !current.trim().is_empty() {
        cols.push(current.trim().to_string());
    }
    cols
}

fn is_placeholder_cell(value: &str) -> bool {
    let trimmed = value.trim();
    trimmed.is_empty() || trimmed == "-" || trimmed.eq_ignore_ascii_case("n/a")
}

/// Parses `litert-lm list` stdout while ignoring Python deprecation/warning preamble lines.
pub fn parse_litert_list_output(output: &str) -> ModelListResult {
    let mut models_dir: Option<String> = None;
    let mut header_seen = false;
    let mut models = Vec::new();

    for raw_line in output.lines() {
        let trimmed = raw_line.trim();
        if let Some(dir) = trimmed.strip_prefix("Listing models in:") {
            let path = dir.trim();
            if !path.is_empty() {
                models_dir = Some(path.to_string());
            }
            continue;
        }

        if is_cli_preamble_noise(trimmed) {
            continue;
        }

        let upper_tokens: Vec<String> = trimmed
            .split_whitespace()
            .map(|t| t.to_ascii_uppercase())
            .collect();
        if upper_tokens.first().map(|s| s.as_str()) == Some("ID")
            && (upper_tokens.contains(&"SIZE".to_string())
                || upper_tokens.contains(&"MODIFIED".to_string()))
        {
            header_seen = true;
            continue;
        }

        if !header_seen {
            continue;
        }

        let cols = split_table_columns(trimmed);
        let Some(id) = cols.first().map(|s| s.trim().to_string()) else {
            continue;
        };
        if id.is_empty() {
            continue;
        }

        let size = cols
            .get(1)
            .filter(|s| !is_placeholder_cell(s))
            .cloned();
        let modified = cols
            .get(2)
            .filter(|s| !is_placeholder_cell(s))
            .cloned();
        let backend = cols
            .get(3)
            .filter(|s| !is_placeholder_cell(s))
            .cloned();

        models.push(ModelInfo {
            name: id.clone(),
            capability: infer_model_capability(&id),
            id,
            size,
            modified,
            backend,
            source: ModelSource::Cli,
        });
    }

    ModelListResult { models_dir, models }
}

/// Merges CLI `litert-lm list` entries with `/v1/models` API entries when available.
pub fn merge_model_lists(cli_models: Vec<ModelInfo>, api_ids: Option<Vec<String>>) -> Vec<ModelInfo> {
    let Some(api_ids) = api_ids else {
        return cli_models;
    };

    let mut by_id: HashMap<String, ModelInfo> = HashMap::new();
    let mut order: Vec<String> = Vec::new();

    for model in cli_models {
        order.push(model.id.clone());
        by_id.insert(model.id.clone(), model);
    }

    for api_id in api_ids {
        let trimmed = api_id.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(existing) = by_id.get_mut(trimmed) {
            existing.source = ModelSource::Both;
        } else {
            let id = trimmed.to_string();
            order.push(id.clone());
            by_id.insert(
                id.clone(),
                ModelInfo {
                    name: id.clone(),
                    capability: infer_model_capability(&id),
                    id,
                    size: None,
                    modified: None,
                    backend: None,
                    source: ModelSource::Api,
                },
            );
        }
    }

    order.into_iter().filter_map(|id| by_id.remove(&id)).collect()
}

fn check_no_flag_or_control(value: &str, field: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{field} cannot be empty."));
    }
    if trimmed.starts_with('-') {
        return Err(format!("{field} cannot start with '-'."));
    }
    if trimmed.chars().any(|c| c == '\0' || c == '\r' || c == '\n') {
        return Err(format!("{field} contains invalid control characters."));
    }
    Ok(trimmed.to_string())
}

pub fn validate_repo_id(repo_id: &str) -> Result<String, String> {
    let trimmed = check_no_flag_or_control(repo_id, "Hugging Face repository ID")?;
    if trimmed.len() > 200 {
        return Err("Hugging Face repository ID is too long.".to_string());
    }
    let parts: Vec<&str> = trimmed.split('/').collect();
    if parts.len() != 2 {
        return Err("Repository ID must be in 'owner/name' format.".to_string());
    }
    for part in parts {
        if part.is_empty()
            || part.starts_with('-')
            || part.starts_with('.')
            || part.contains("..")
            || !part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        {
            return Err("Repository ID contains invalid characters.".to_string());
        }
    }
    Ok(trimmed)
}

pub fn validate_model_file(model_file: &str) -> Result<String, String> {
    let trimmed = check_no_flag_or_control(model_file, "Model filename")?;
    if trimmed.starts_with('/') || trimmed.starts_with('\\') || trimmed.contains(':') {
        return Err("Model filename must be a relative path inside the repository.".to_string());
    }
    if trimmed.split(['/', '\\']).any(|seg| seg == "..") {
        return Err("Model filename cannot contain '..'.".to_string());
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '/'))
    {
        return Err("Model filename contains invalid characters.".to_string());
    }
    if !trimmed.to_ascii_lowercase().ends_with(".litertlm") {
        return Err("Model filename must end with .litertlm.".to_string());
    }
    Ok(trimmed)
}

pub fn validate_model_id(model_id: &str, field: &str) -> Result<String, String> {
    let trimmed = check_no_flag_or_control(model_id, field)?;
    if trimmed.len() > 128 {
        return Err(format!("{field} must be 128 characters or fewer."));
    }
    if trimmed.contains("..") || trimmed.chars().any(char::is_whitespace) {
        return Err(format!("{field} cannot contain whitespace or '..'."));
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '/' | '-'))
    {
        return Err(format!("{field} contains unsupported characters."));
    }
    Ok(trimmed)
}

pub fn validate_local_import_path(local_path: &str) -> Result<PathBuf, String> {
    let trimmed = check_no_flag_or_control(local_path, "Model file path")?;
    let raw_path = Path::new(&trimmed);
    let canonical = std::fs::canonicalize(raw_path)
        .map_err(|err| format!("Model file is not accessible: {err}"))?;
    let metadata = std::fs::metadata(&canonical)
        .map_err(|err| format!("Unable to inspect model file: {err}"))?;
    if !metadata.is_file() {
        return Err("Selected path must be a regular .litertlm file.".to_string());
    }
    let ext_ok = canonical
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("litertlm"))
        .unwrap_or(false);
    if !ext_ok {
        return Err("Selected file must have a .litertlm extension.".to_string());
    }
    std::fs::File::open(&canonical)
        .map_err(|err| format!("Selected file is not readable: {err}"))?;
    let canonical_str = canonical.to_string_lossy();
    if canonical_str.starts_with('-') {
        return Err("Model file path cannot start with '-'.".to_string());
    }
    Ok(canonical)
}

pub fn build_hf_import_args(
    repo_id: &str,
    model_file: Option<&str>,
    alias: Option<&str>,
) -> Vec<String> {
    let mut args = vec![
        "import".to_string(),
        "--from-huggingface-repo".to_string(),
        repo_id.to_string(),
    ];
    if let Some(file) = model_file {
        args.push(file.to_string());
    }
    if let Some(id) = alias {
        args.push(id.to_string());
    }
    args
}

pub fn build_local_import_args(canonical_path: &Path, alias: Option<&str>) -> Vec<String> {
    let mut args = vec![
        "import".to_string(),
        canonical_path.to_string_lossy().into_owned(),
    ];
    if let Some(id) = alias {
        args.push(id.to_string());
    }
    args
}

pub fn build_delete_args(model_id: &str) -> Vec<String> {
    vec!["delete".to_string(), model_id.to_string()]
}

pub fn extract_progress_pct(line: &str) -> Option<f32> {
    let idx = line.find('%')?;
    let prefix = &line[..idx];
    let num_str: String = prefix
        .chars()
        .rev()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    let val = num_str.parse::<f32>().ok()?;
    if (0.0..=100.0).contains(&val) {
        Some(val)
    } else {
        None
    }
}

pub fn detect_hf_auth_error(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("401")
        || lower.contains("403")
        || lower.contains("unauthorized")
        || lower.contains("forbidden")
        || lower.contains("gated repo")
        || lower.contains("restricted")
        || lower.contains("invalid token")
        || lower.contains("huggingface_token")
        || lower.contains("hf_token")
}

pub fn filter_litertlm_filenames<'a>(names: impl IntoIterator<Item = &'a str>) -> Vec<String> {
    let mut files: Vec<String> = names
        .into_iter()
        .map(str::trim)
        .filter(|name| !name.is_empty() && name.to_ascii_lowercase().ends_with(".litertlm"))
        .map(ToOwned::to_owned)
        .collect();
    files.sort();
    files.dedup();
    files
}

enum HfRepoLookupError {
    Status(String),
    Transport,
}

async fn fetch_hf_litertlm_files(
    repo_id: &str,
    hf_token: Option<&str>,
) -> Result<Vec<String>, HfRepoLookupError> {
    let client = reqwest::Client::builder()
        .timeout(HF_API_TIMEOUT)
        .build()
        .map_err(|_| HfRepoLookupError::Transport)?;
    let url = format!("https://huggingface.co/api/models/{repo_id}");
    let mut req = client.get(&url);
    if let Some(token) = hf_token.map(str::trim).filter(|t| !t.is_empty()) {
        req = req.bearer_auth(token);
    }
    let resp = req
        .send()
        .await
        .map_err(|_| HfRepoLookupError::Transport)?;
    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(HfRepoLookupError::Status(format!(
            "Hugging Face repository `{repo_id}` requires authentication or access permission. Configure your HF token in Settings."
        )));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(HfRepoLookupError::Status(format!(
            "Hugging Face repository `{repo_id}` was not found."
        )));
    }
    if !status.is_success() {
        return Err(HfRepoLookupError::Transport);
    }
    let parsed: HfModelResponse = resp
        .json()
        .await
        .map_err(|_| HfRepoLookupError::Transport)?;
    let siblings = parsed.siblings.unwrap_or_default();
    Ok(filter_litertlm_filenames(
        siblings.iter().map(|s| s.rfilename.as_str()),
    ))
}

#[tauri::command]
pub async fn list_hf_repo_files(
    state: State<'_, AppState>,
    repo_id: String,
) -> Result<Vec<String>, String> {
    let clean_repo = validate_repo_id(&repo_id)?;
    let hf_token = get_hf_token(&state);
    fetch_hf_litertlm_files(&clean_repo, hf_token.as_deref())
        .await
        .map_err(|err| match err {
            HfRepoLookupError::Status(msg) => msg,
            HfRepoLookupError::Transport => {
                format!("Could not reach Hugging Face to list files for `{clean_repo}`.")
            }
        })
}

async fn fetch_api_model_ids(port: u16) -> Option<Vec<String>> {
    let client = reqwest::Client::builder()
        .timeout(API_MODELS_TIMEOUT)
        .build()
        .ok()?;
    let url = format!("http://127.0.0.1:{port}/v1/models");
    let resp = client.get(&url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let parsed: ApiModelsResponse = resp.json().await.ok()?;
    Some(
        parsed
            .data
            .unwrap_or_default()
            .into_iter()
            .map(|entry| entry.id)
            .collect(),
    )
}

#[tauri::command]
pub async fn list_models(state: State<'_, AppState>) -> Result<ModelListResult, String> {
    let litert_bin = resolve_litert_bin(&state);
    let (engine_state, internal_port) = {
        let status = state.get_engine_status();
        (status.state, status.port)
    };

    let runner = TokioCommandRunner;
    let output = runner
        .run_capture(&litert_bin, &["list"], LIST_TIMEOUT)
        .await
        .map_err(|err| format!("Failed to run `litert-lm list`: {err}"))?;

    if !output.success {
        let detail = if !output.stderr.trim().is_empty() {
            output.stderr.trim()
        } else {
            output.stdout.trim()
        };
        return Err(format!("`litert-lm list` failed: {detail}"));
    }

    let mut parsed = parse_litert_list_output(&output.stdout);
    let api_ids = if matches!(
        engine_state,
        EngineLifecycleState::Running | EngineLifecycleState::AttachedExternal
    ) {
        fetch_api_model_ids(internal_port).await
    } else {
        None
    };

    parsed.models = merge_model_lists(parsed.models, api_ids);
    Ok(parsed)
}

pub fn acquire_model_job_slot(
    state: &AppState,
    kind: ModelJobKind,
    target: String,
) -> Result<(String, oneshot::Receiver<()>, ModelJobStatus), String> {
    let mut status_guard = state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned");
    if status_guard.state == ModelJobState::Running {
        return Err("Another model transfer is already in progress.".to_string());
    }

    let job_id = Uuid::new_v4().to_string();
    let (cancel_tx, cancel_rx) = oneshot::channel();
    let next_status = ModelJobStatus {
        job_id: Some(job_id.clone()),
        kind: Some(kind),
        state: ModelJobState::Running,
        target: Some(target),
        progress_pct: None,
        logs: Vec::new(),
        error: None,
        auth_error: false,
        started_at: Some(chrono::Utc::now().to_rfc3339()),
        finished_at: None,
    };

    *status_guard = next_status.clone();
    *state
        .model_job_handle
        .lock()
        .expect("model job handle lock poisoned") = Some(ActiveModelJobHandle {
        job_id: job_id.clone(),
        pid: None,
        cancel_tx: Some(cancel_tx),
    });

    Ok((job_id, cancel_rx, next_status))
}

fn append_job_log(state: &AppState, job_id: &str, line: &str, progress_pct: Option<f32>) {
    let mut guard = state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned");
    if guard.job_id.as_deref() != Some(job_id) {
        return;
    }
    if guard.logs.len() >= MAX_JOB_LOG_LINES {
        let drop_count = guard.logs.len() - MAX_JOB_LOG_LINES + 1;
        guard.logs.drain(0..drop_count);
    }
    guard.logs.push(line.to_string());
    if let Some(pct) = progress_pct {
        guard.progress_pct = Some(pct);
    }
}

fn finalize_job_status(
    state: &AppState,
    job_id: &str,
    final_state: ModelJobState,
    error: Option<String>,
    auth_error: bool,
) -> Option<ModelJobStatus> {
    {
        let mut handle_guard = state
            .model_job_handle
            .lock()
            .expect("model job handle lock poisoned");
        if handle_guard
            .as_ref()
            .is_some_and(|h| h.job_id == job_id)
        {
            *handle_guard = None;
        }
    }

    let mut status_guard = state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned");
    if status_guard.job_id.as_deref() != Some(job_id) {
        return None;
    }
    status_guard.state = final_state;
    status_guard.error = error;
    status_guard.auth_error = auth_error;
    status_guard.finished_at = Some(chrono::Utc::now().to_rfc3339());
    if final_state == ModelJobState::Succeeded {
        status_guard.progress_pct = Some(100.0);
    }
    Some(status_guard.clone())
}

fn kill_process_tree_by_pid(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/T", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    #[cfg(not(windows))]
    {
        let _ = std::process::Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .output();
    }
}

async fn pump_cr_lf_stream<R: AsyncRead + Unpin + Send + 'static>(
    mut reader: R,
    stream_name: &'static str,
    tx: mpsc::UnboundedSender<(&'static str, String)>,
) {
    let mut buf = [0u8; 4096];
    let mut pending = Vec::new();

    while let Ok(n) = reader.read(&mut buf).await {
        if n == 0 {
            break;
        }
        for &b in &buf[..n] {
            if b == b'\n' || b == b'\r' {
                if !pending.is_empty() {
                    let line = String::from_utf8_lossy(&pending).trim().to_string();
                    pending.clear();
                    if !line.is_empty() {
                        let _ = tx.send((stream_name, line));
                    }
                }
            } else {
                pending.push(b);
            }
        }
    }

    if !pending.is_empty() {
        let line = String::from_utf8_lossy(&pending).trim().to_string();
        if !line.is_empty() {
            let _ = tx.send((stream_name, line));
        }
    }
}

pub fn format_transfer_failure_message(code_label: &str, combined_tail: &str) -> String {
    if combined_tail.contains("NoConsoleScreenBufferError")
        || combined_tail.contains("No Windows console found")
    {
        return format!(
            "Model transfer failed ({code_label}): this repository requires selecting a .litertlm file interactively, which is not supported in background mode. Specify the exact Model File (.litertlm) and try again."
        );
    }
    if combined_tail.is_empty() {
        format!("Model transfer failed ({code_label}).")
    } else {
        format!("Model transfer failed ({code_label}): {combined_tail}")
    }
}

fn spawn_model_transfer_job(
    app: AppHandle,
    job_id: String,
    kind: ModelJobKind,
    litert_bin: String,
    args: Vec<String>,
    hf_token: Option<String>,
    mut cancel_rx: oneshot::Receiver<()>,
) {
    tokio::spawn(async move {
        let mut cmd = hidden_tokio_command(&litert_bin);
        cmd.args(&args);
        if let Some(ref token) = hf_token {
            cmd.env("HF_TOKEN", token);
            cmd.env("HUGGING_FACE_HUB_TOKEN", token);
        }
        cmd.kill_on_drop(true);

        let mut child = match cmd.spawn() {
            Ok(child) => child,
            Err(err) => {
                let state = app.state::<AppState>();
                let msg = redact_secret(&format!("Failed to spawn `{litert_bin}`: {err}"), hf_token.as_deref());
                if let Some(final_status) =
                    finalize_job_status(&state, &job_id, ModelJobState::Failed, Some(msg), false)
                {
                    let _ = app.emit(EVENT_MODEL_COMPLETE, final_status);
                }
                return;
            }
        };

        let child_pid = child.id();
        {
            let state = app.state::<AppState>();
            let mut handle_guard = state
                .model_job_handle
                .lock()
                .expect("model job handle lock poisoned");
            if let Some(handle) = handle_guard.as_mut() {
                if handle.job_id == job_id {
                    handle.pid = child_pid;
                }
            }
        }

        let (line_tx, mut line_rx) = mpsc::unbounded_channel::<(&'static str, String)>();
        let stdout_task = child
            .stdout
            .take()
            .map(|stdout| tokio::spawn(pump_cr_lf_stream(stdout, "stdout", line_tx.clone())));
        let stderr_task = child
            .stderr
            .take()
            .map(|stderr| tokio::spawn(pump_cr_lf_stream(stderr, "stderr", line_tx.clone())));
        drop(line_tx);

        let app_for_logs = app.clone();
        let job_id_for_logs = job_id.clone();
        let token_for_logs = hf_token.clone();
        let log_drain_task = tokio::spawn(async move {
            let mut tail = Vec::new();
            while let Some((stream_name, raw_line)) = line_rx.recv().await {
                let redacted = redact_secret(&raw_line, token_for_logs.as_deref());
                let progress_pct = extract_progress_pct(&redacted);
                let state = app_for_logs.state::<AppState>();
                append_job_log(&state, &job_id_for_logs, &redacted, progress_pct);
                let log_source = match kind {
                    ModelJobKind::Pull => LogSource::Pull,
                    ModelJobKind::Import => LogSource::Import,
                };
                state.ingest_log(&app_for_logs, log_source, stream_name, redacted.clone());
                let _ = app_for_logs.emit(
                    EVENT_MODEL_PROGRESS,
                    ModelProgressEvent {
                        job_id: job_id_for_logs.clone(),
                        kind,
                        progress_pct,
                        line: redacted.clone(),
                    },
                );
                if tail.len() >= 10 {
                    tail.remove(0);
                }
                tail.push(redacted);
            }
            tail
        });

        let mut cancelled = false;
        let exit_status = tokio::select! {
            _ = &mut cancel_rx => {
                cancelled = true;
                if let Some(pid) = child_pid {
                    kill_process_tree_by_pid(pid);
                }
                let _ = child.start_kill();
                child.wait().await
            }
            status = child.wait() => status,
        };

        if let Some(task) = stdout_task {
            let _ = task.await;
        }
        if let Some(task) = stderr_task {
            let _ = task.await;
        }
        let tail = log_drain_task.await.unwrap_or_default();

        let state = app.state::<AppState>();
        let (final_state, error_msg, auth_error) = if cancelled {
            let cancel_note = "Transfer cancelled by user.".to_string();
            append_job_log(&state, &job_id, &cancel_note, None);
            (ModelJobState::Cancelled, None, false)
        } else {
            match exit_status {
                Ok(status) if status.success() => (ModelJobState::Succeeded, None, false),
                Ok(status) => {
                    let combined = tail.join(" | ");
                    let auth = detect_hf_auth_error(&combined);
                    let code_label = status
                        .code()
                        .map(|c| format!("exit code {c}"))
                        .unwrap_or_else(|| "terminated".to_string());
                    let msg = redact_secret(
                        &format_transfer_failure_message(&code_label, &combined),
                        hf_token.as_deref(),
                    );
                    (ModelJobState::Failed, Some(msg), auth)
                }
                Err(err) => (
                    ModelJobState::Failed,
                    Some(redact_secret(
                        &format!("Failed waiting for model transfer: {err}"),
                        hf_token.as_deref(),
                    )),
                    false,
                ),
            }
        };

        if let Some(final_status) =
            finalize_job_status(&state, &job_id, final_state, error_msg, auth_error)
        {
            let _ = app.emit(EVENT_MODEL_COMPLETE, final_status);
        }
    });
}

#[tauri::command]
pub async fn pull_model(
    app: AppHandle,
    state: State<'_, AppState>,
    repo_id: String,
    model_file: Option<String>,
    alias: Option<String>,
) -> Result<ModelJobStatus, String> {
    let clean_repo = validate_repo_id(&repo_id)?;
    let clean_file = model_file
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(validate_model_file)
        .transpose()?;
    let clean_alias = alias
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| validate_model_id(s, "Model alias"))
        .transpose()?;

    let litert_bin = resolve_litert_bin(&state);
    let hf_token = get_hf_token(&state);
    let resolved_file = match clean_file {
        Some(file) => Some(file),
        None => match fetch_hf_litertlm_files(&clean_repo, hf_token.as_deref()).await {
            Ok(files) if files.is_empty() => {
                return Err(format!("No .litertlm files were found in `{clean_repo}`."));
            }
            Ok(mut files) if files.len() == 1 => Some(validate_model_file(&files.remove(0))?),
            Ok(files) => {
                return Err(format!(
                    "Repository `{clean_repo}` contains multiple .litertlm files ({}). Specify the Model File before pulling.",
                    files.join(", ")
                ));
            }
            Err(HfRepoLookupError::Status(msg)) => return Err(msg),
            Err(HfRepoLookupError::Transport) => None,
        },
    };
    let args = build_hf_import_args(&clean_repo, resolved_file.as_deref(), clean_alias.as_deref());
    let (job_id, cancel_rx, initial_status) =
        acquire_model_job_slot(&state, ModelJobKind::Pull, clean_repo)?;

    spawn_model_transfer_job(
        app,
        job_id,
        ModelJobKind::Pull,
        litert_bin,
        args,
        hf_token,
        cancel_rx,
    );

    Ok(initial_status)
}

#[tauri::command]
pub async fn import_model(
    app: AppHandle,
    state: State<'_, AppState>,
    local_path: String,
    alias: Option<String>,
) -> Result<ModelJobStatus, String> {
    let canonical = validate_local_import_path(&local_path)?;
    let clean_alias = alias
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| validate_model_id(s, "Model alias"))
        .transpose()?;

    let target_label = canonical
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "local.litertlm".to_string());
    let litert_bin = resolve_litert_bin(&state);
    let args = build_local_import_args(&canonical, clean_alias.as_deref());
    let (job_id, cancel_rx, initial_status) =
        acquire_model_job_slot(&state, ModelJobKind::Import, target_label)?;

    spawn_model_transfer_job(
        app,
        job_id,
        ModelJobKind::Import,
        litert_bin,
        args,
        None,
        cancel_rx,
    );

    Ok(initial_status)
}

pub fn cancel_model_job_with<F>(state: &AppState, kill_pid: F) -> ModelJobStatus
where
    F: FnOnce(u32),
{
    let handle = {
        let mut handle_guard = state
            .model_job_handle
            .lock()
            .expect("model job handle lock poisoned");
        handle_guard.take()
    };

    if let Some(mut active) = handle {
        if let Some(tx) = active.cancel_tx.take() {
            let _ = tx.send(());
        }
        if let Some(pid) = active.pid {
            kill_pid(pid);
        }
        let mut status_guard = state
            .model_job_status
            .lock()
            .expect("model job status lock poisoned");
        if status_guard.job_id.as_deref() == Some(&active.job_id) {
            status_guard.state = ModelJobState::Cancelled;
            status_guard.finished_at = Some(chrono::Utc::now().to_rfc3339());
            status_guard.logs.push("Transfer cancelled by user.".to_string());
        }
        return status_guard.clone();
    }

    state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned")
        .clone()
}

#[tauri::command]
pub async fn cancel_model_job(state: State<'_, AppState>) -> Result<ModelJobStatus, String> {
    Ok(cancel_model_job_with(&state, kill_process_tree_by_pid))
}

#[tauri::command]
pub fn get_model_job_status(state: State<'_, AppState>) -> ModelJobStatus {
    state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned")
        .clone()
}

pub fn ensure_no_active_transfer(state: &AppState) -> Result<(), String> {
    let guard = state
        .model_job_status
        .lock()
        .expect("model job status lock poisoned");
    if guard.state == ModelJobState::Running {
        return Err(
            "Cannot remove a model while a pull or import transfer is in progress.".to_string(),
        );
    }
    Ok(())
}

#[tauri::command]
pub async fn remove_model(state: State<'_, AppState>, model_id: String) -> Result<(), String> {
    ensure_no_active_transfer(&state)?;
    let clean_id = validate_model_id(&model_id, "Model ID")?;
    let litert_bin = resolve_litert_bin(&state);
    let args = build_delete_args(&clean_id);
    let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();

    let runner = TokioCommandRunner;
    let output = runner
        .run_capture(&litert_bin, &arg_refs, DELETE_TIMEOUT)
        .await
        .map_err(|err| format!("Failed to run `litert-lm delete`: {err}"))?;

    if !output.success {
        let detail = if !output.stderr.trim().is_empty() {
            output.stderr.trim()
        } else {
            output.stdout.trim()
        };
        return Err(format!("`litert-lm delete` failed: {detail}"));
    }

    Ok(())
}

pub fn shutdown_active_model_job(state: &AppState) {
    let _ = cancel_model_job_with(state, kill_process_tree_by_pid);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::Arc;
    use tempfile::tempdir;

    #[test]
    fn parses_list_output_ignoring_python_future_warning_noise() {
        let sample = "\
C:\\Python310\\site-packages\\litert_lm_cli\\main.py:22: FutureWarning: litert-lm support for Python 3.10 is deprecated.
  import litert_lm
WARNING: litert-lm-cli support for Python 3.10 and older is deprecated.
Listing models in: C:\\Users\\Buddhi\\.litert-lm\\models
ID                                SIZE      MODIFIED
litert-community/gemma-4-E2B-it   2.58 GB   2026-11-29 14:30
embeddinggemma-2-740m             485 MB    2026-11-28 09:15
";
        let result = parse_litert_list_output(sample);
        assert_eq!(
            result.models_dir.as_deref(),
            Some("C:\\Users\\Buddhi\\.litert-lm\\models")
        );
        assert_eq!(result.models.len(), 2);
        assert_eq!(result.models[0].id, "litert-community/gemma-4-E2B-it");
        assert_eq!(result.models[0].size.as_deref(), Some("2.58 GB"));
        assert_eq!(
            result.models[0].modified.as_deref(),
            Some("2026-11-29 14:30")
        );
        assert_eq!(result.models[0].capability, ModelCapability::Multimodal);
        assert_eq!(result.models[1].capability, ModelCapability::Embedding);
    }

    #[test]
    fn parses_empty_table_without_error() {
        let sample = "\
WARNING: deprecated
Listing models in: /home/user/.litert-lm/models
ID                          SIZE            MODIFIED
";
        let result = parse_litert_list_output(sample);
        assert_eq!(result.models.len(), 0);
        assert_eq!(
            result.models_dir.as_deref(),
            Some("/home/user/.litert-lm/models")
        );
    }

    #[test]
    fn merges_cli_and_api_models_preserving_richer_fields() {
        let cli = vec![ModelInfo {
            id: "gemma-4-E2B".into(),
            name: "gemma-4-E2B".into(),
            size: Some("2.58 GB".into()),
            modified: Some("2026-11-29".into()),
            capability: ModelCapability::Multimodal,
            backend: None,
            source: ModelSource::Cli,
        }];
        let merged = merge_model_lists(
            cli,
            Some(vec!["gemma-4-E2B".into(), "external-only".into()]),
        );
        assert_eq!(merged.len(), 2);
        assert_eq!(merged[0].source, ModelSource::Both);
        assert_eq!(merged[0].size.as_deref(), Some("2.58 GB"));
        assert_eq!(merged[1].id, "external-only");
        assert_eq!(merged[1].source, ModelSource::Api);

        let cli_only = merge_model_lists(merged.clone(), None);
        assert_eq!(cli_only.len(), 2);
    }

    #[test]
    fn infers_model_capabilities_accurately() {
        assert_eq!(
            infer_model_capability("litert-community/embeddinggemma-2-740m-litert-lm"),
            ModelCapability::Embedding
        );
        assert_eq!(
            infer_model_capability("litert-community/gemma-4-E2B-it-litert-lm"),
            ModelCapability::Multimodal
        );
        assert_eq!(
            infer_model_capability("litert-community/gemma-4-E4B-it-litert-lm"),
            ModelCapability::Multimodal
        );
        assert_eq!(infer_model_capability("gemma-2b-it"), ModelCapability::Chat);
        assert_eq!(
            infer_model_capability("custom-local-01"),
            ModelCapability::Unknown
        );
    }

    #[test]
    fn validates_inputs_and_rejects_flag_injection() {
        assert!(validate_repo_id("litert-community/gemma-4-E2B-it-litert-lm").is_ok());
        assert!(validate_repo_id("").is_err());
        assert!(validate_repo_id("--config").is_err());
        assert!(validate_repo_id("single-segment").is_err());
        assert!(validate_repo_id("owner/../evil").is_err());

        assert!(validate_model_file("gemma-4-E2B-it.litertlm").is_ok());
        assert!(validate_model_file("-evil.litertlm").is_err());
        assert!(validate_model_file("../secret.litertlm").is_err());
        assert!(validate_model_file("weights.gguf").is_err());

        assert!(validate_model_id("my-model_1", "Model ID").is_ok());
        assert!(validate_model_id("--help", "Model ID").is_err());
        assert!(validate_model_id("bad id", "Model ID").is_err());
    }

    #[test]
    fn validates_local_import_path_with_tempfile() {
        let dir = tempdir().unwrap();
        let valid_file = dir.path().join("sample.litertlm");
        std::fs::write(&valid_file, b"litertlm").unwrap();
        let bad_ext = dir.path().join("sample.gguf");
        std::fs::write(&bad_ext, b"gguf").unwrap();

        assert!(validate_local_import_path(valid_file.to_str().unwrap()).is_ok());
        assert!(validate_local_import_path(bad_ext.to_str().unwrap()).is_err());
        assert!(validate_local_import_path(dir.path().to_str().unwrap()).is_err());
        assert!(validate_local_import_path(dir.path().join("missing.litertlm").to_str().unwrap()).is_err());
    }

    #[test]
    fn builds_exact_cli_arg_vectors() {
        assert_eq!(
            build_hf_import_args(
                "litert-community/gemma-4-E2B-it-litert-lm",
                Some("gemma-4-E2B-it.litertlm"),
                Some("gemma4-e2b"),
            ),
            vec![
                "import",
                "--from-huggingface-repo",
                "litert-community/gemma-4-E2B-it-litert-lm",
                "gemma-4-E2B-it.litertlm",
                "gemma4-e2b",
            ]
        );
        assert_eq!(
            build_local_import_args(Path::new("/tmp/model.litertlm"), None),
            vec!["import", "/tmp/model.litertlm"]
        );
        assert_eq!(
            build_delete_args("gemma4-e2b"),
            vec!["delete", "gemma4-e2b"]
        );
    }

    #[test]
    fn single_flight_lock_cancellation_and_remove_guard_work() {
        let state = AppState::default();
        let (job_id, _rx, status) =
            acquire_model_job_slot(&state, ModelJobKind::Pull, "org/repo".into()).unwrap();
        assert_eq!(status.state, ModelJobState::Running);

        // Concurrent pull/import or remove must be rejected while running.
        assert!(acquire_model_job_slot(&state, ModelJobKind::Import, "file".into()).is_err());
        assert!(ensure_no_active_transfer(&state).is_err());

        // Simulate PID registration and cancel.
        {
            let mut handle = state.model_job_handle.lock().unwrap();
            handle.as_mut().unwrap().pid = Some(4242);
        }
        let killed_pid = Arc::new(AtomicU32::new(0));
        let killed_clone = Arc::clone(&killed_pid);
        let cancelled = cancel_model_job_with(&state, move |pid| {
            killed_clone.store(pid, Ordering::SeqCst);
        });
        assert_eq!(killed_pid.load(Ordering::SeqCst), 4242);
        assert_eq!(cancelled.state, ModelJobState::Cancelled);
        assert_eq!(cancelled.job_id.as_deref(), Some(job_id.as_str()));

        // Lock is now released for subsequent operations.
        assert!(ensure_no_active_transfer(&state).is_ok());
        assert!(acquire_model_job_slot(&state, ModelJobKind::Pull, "org/repo2".into()).is_ok());
    }

    #[test]
    fn detects_hf_auth_errors_and_extracts_progress() {
        assert!(detect_hf_auth_error("401 Client Error: Unauthorized for url"));
        assert!(detect_hf_auth_error("Access to gated repo requires HF_TOKEN"));
        assert!(!detect_hf_auth_error("Downloaded 52% of weights"));
        assert_eq!(extract_progress_pct("Downloading:  42% |███|"), Some(42.0));
        assert_eq!(extract_progress_pct("100.0%"), Some(100.0));
    }

    #[test]
    fn filters_and_dedups_litertlm_filenames() {
        let files = filter_litertlm_filenames([
            "README.md",
            "config.json",
            "model-q8.litertlm",
            "model-q4.LITERTLM",
            "model-q8.litertlm",
            "  ",
        ]);
        assert_eq!(files, vec!["model-q4.LITERTLM", "model-q8.litertlm"]);
    }

    #[test]
    fn formats_no_console_error_with_actionable_hint() {
        let msg = format_transfer_failure_message(
            "exit code 1",
            "raise NoConsoleScreenBufferError | prompt_toolkit.output.win32.NoConsoleScreenBufferError: No Windows console found.",
        );
        assert!(msg.contains("Specify the exact Model File (.litertlm)"));
    }
}
