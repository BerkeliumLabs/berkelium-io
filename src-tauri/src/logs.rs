use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::state::{AppState, LogEntry};

pub const EVENT_LITERT_LOG: &str = "litert-log";

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Debug,
    Info,
    Warn,
    Error,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LogSource {
    Serve,
    Pull,
    Import,
    Cli,
}

fn is_absl_prefix(trimmed: &str) -> Option<LogLevel> {
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 5 && bytes[1..5].iter().all(|b| b.is_ascii_digit()) {
        return match bytes[0] {
            b'D' => Some(LogLevel::Debug),
            b'I' => Some(LogLevel::Info),
            b'W' => Some(LogLevel::Warn),
            b'E' | b'F' => Some(LogLevel::Error),
            _ => None,
        };
    }
    None
}

fn has_token_prefix(upper: &str, token: &str) -> bool {
    upper.starts_with(token)
        && upper[token.len()..]
            .chars()
            .next()
            .is_some_and(|c| c == ':' || c == ']' || c.is_whitespace())
}

/// Infers severity from common CLI, Python, and absl log prefixes,
/// falling back to `Info` for `stdout` and `Warn` for `stderr`.
pub fn infer_level(stream: &str, line: &str) -> LogLevel {
    let trimmed = line.trim_start();
    if let Some(level) = is_absl_prefix(trimmed) {
        return level;
    }

    let upper = trimmed.to_ascii_uppercase();
    if upper.starts_with("TRACEBACK (MOST RECENT CALL LAST)")
        || upper.contains("[ERROR]")
        || upper.contains("[CRITICAL]")
        || upper.contains("[FATAL]")
        || has_token_prefix(&upper, "ERROR")
        || has_token_prefix(&upper, "CRITICAL")
        || has_token_prefix(&upper, "FATAL")
    {
        return LogLevel::Error;
    }

    if upper.contains("[WARN]")
        || upper.contains("[WARNING]")
        || has_token_prefix(&upper, "WARNING")
        || has_token_prefix(&upper, "WARN")
    {
        return LogLevel::Warn;
    }

    if upper.contains("[INFO]") || has_token_prefix(&upper, "INFO") {
        return LogLevel::Info;
    }

    if upper.contains("[DEBUG]") || has_token_prefix(&upper, "DEBUG") {
        return LogLevel::Debug;
    }

    if stream == "stderr" {
        LogLevel::Warn
    } else {
        LogLevel::Info
    }
}

pub fn collect_logs(state: &AppState) -> Vec<LogEntry> {
    state
        .logs
        .lock()
        .expect("log buffer lock is poisoned")
        .iter()
        .cloned()
        .collect()
}

pub fn clear_log_buffer(state: &AppState) {
    state
        .logs
        .lock()
        .expect("log buffer lock is poisoned")
        .clear();
}

pub fn write_exported_logs(path: &str, content: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Export path cannot be empty.".to_string());
    }
    let target = Path::new(trimmed);
    if !target.is_absolute() {
        return Err("Export path must be an absolute file path.".to_string());
    }
    let valid_ext = target
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("log") || e.eq_ignore_ascii_case("txt"));
    if !valid_ext {
        return Err("Export file must have a .log or .txt extension.".to_string());
    }

    std::fs::write(target, content.as_bytes())
        .map_err(|err| format!("Failed to write log file `{trimmed}`: {err}"))
}

#[tauri::command]
pub fn get_logs(state: State<'_, AppState>) -> Vec<LogEntry> {
    collect_logs(&state)
}

#[tauri::command]
pub fn clear_logs(state: State<'_, AppState>) {
    clear_log_buffer(&state);
}

#[tauri::command]
pub fn export_logs(path: String, content: String) -> Result<(), String> {
    write_exported_logs(&path, &content)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{AppState, MAX_LOG_ENTRIES};

    #[test]
    fn infers_levels_from_cli_python_and_absl_prefixes() {
        assert_eq!(infer_level("stdout", "DEBUG: initializing cache"), LogLevel::Debug);
        assert_eq!(infer_level("stderr", "[debug] loading weights"), LogLevel::Debug);
        assert_eq!(infer_level("stderr", "INFO: server listening"), LogLevel::Info);
        assert_eq!(infer_level("stdout", "I1130 12:00:00.123456 1234 server.cc:42] Ready"), LogLevel::Info);
        assert_eq!(infer_level("stdout", "W1130 12:00:00.123456 1234 server.cc:42] Slow"), LogLevel::Warn);
        assert_eq!(infer_level("stdout", "WARNING: deprecated flag"), LogLevel::Warn);
        assert_eq!(infer_level("stdout", "E1130 12:00:00.123456 1234 server.cc:42] Failed"), LogLevel::Error);
        assert_eq!(infer_level("stdout", "F1130 12:00:00.123456 1234 server.cc:42] Crash"), LogLevel::Error);
        assert_eq!(infer_level("stderr", "Traceback (most recent call last):"), LogLevel::Error);
        assert_eq!(infer_level("stdout", "ERROR: bind failed"), LogLevel::Error);
        assert_eq!(infer_level("stdout", "plain stdout line"), LogLevel::Info);
        assert_eq!(infer_level("stderr", "plain stderr line"), LogLevel::Warn);
    }

    #[test]
    fn serializes_log_entry_with_lowercase_enums() {
        let state = AppState::default();
        let entry = state.push_log_entry(LogSource::Serve, "stdout", "INFO: ready");
        let json = serde_json::to_value(&entry).expect("serialize LogEntry");

        assert_eq!(json["seq"], 1);
        assert_eq!(json["stream"], "stdout");
        assert_eq!(json["level"], "info");
        assert_eq!(json["source"], "serve");
        assert_eq!(json["line"], "INFO: ready");
        assert!(json["timestamp"].as_str().is_some());
    }

    #[test]
    fn assigns_monotonic_seq_and_evicts_fifo_at_capacity() {
        let state = AppState::default();
        let total = MAX_LOG_ENTRIES + 25;
        for i in 0..total {
            state.push_log_entry(LogSource::Cli, "stdout", format!("line-{i}"));
        }

        let logs = state.logs.lock().expect("logs lock");
        assert_eq!(logs.len(), MAX_LOG_ENTRIES);
        assert_eq!(logs.front().map(|e| e.seq), Some(26));
        assert_eq!(logs.front().map(|e| e.line.as_str()), Some("line-25"));
        assert_eq!(logs.back().map(|e| e.seq), Some(total as u64));
        assert_eq!(
            logs.back().map(|e| e.line.as_str()),
            Some("line-5024")
        );
    }

    #[test]
    fn collect_and_clear_logs_preserve_monotonic_seq() {
        let state = AppState::default();
        state.push_log_entry(LogSource::Serve, "stdout", "first");
        state.push_log_entry(LogSource::Pull, "stdout", "second");

        let collected = collect_logs(&state);
        assert_eq!(collected.len(), 2);
        assert_eq!(collected[0].seq, 1);
        assert_eq!(collected[1].seq, 2);

        clear_log_buffer(&state);
        assert!(collect_logs(&state).is_empty());

        let after_clear = state.push_log_entry(LogSource::Import, "stdout", "third");
        assert_eq!(after_clear.seq, 3);
    }

    #[test]
    fn write_exported_logs_validates_path_and_writes_content() {
        assert!(write_exported_logs("", "hello").is_err());
        assert!(write_exported_logs("relative.log", "hello").is_err());

        let temp_dir = std::env::temp_dir().join(format!("berkelium_logs_test_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&temp_dir);

        let bad_ext = temp_dir.join("logs.exe");
        assert!(write_exported_logs(&bad_ext.to_string_lossy(), "hello").is_err());

        let ok_file = temp_dir.join("session.log");
        let payload = "[2026-11-30T10:00:00Z] [INFO] [serve/stdout] ready\n";
        write_exported_logs(&ok_file.to_string_lossy(), payload).expect("write log file");
        let read_back = std::fs::read_to_string(&ok_file).expect("read back log file");
        assert_eq!(read_back, payload);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
