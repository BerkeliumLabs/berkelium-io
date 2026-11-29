use std::collections::VecDeque;
use std::sync::Mutex;

use duckdb::Connection;
use serde::{Deserialize, Serialize};
use tokio::process::Child;
use tokio::task::JoinHandle;

const MAX_LOG_ENTRIES: usize = 5_000;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct ActiveConfig {
    pub proxy_port: u16,
    pub internal_serve_port: u16,
    pub backend: String,
    pub max_num_tokens: u32,
    pub max_output_tokens: u32,
    pub threads: u32,
    pub mtp_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct LogEntry {
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub stream: String,
    pub level: String,
    pub line: String,
}

pub struct AppState {
    pub engine_child: Mutex<Option<Child>>,
    pub proxy_handle: Mutex<Option<JoinHandle<()>>>,
    pub duckdb_connection: Option<Mutex<Connection>>,
    pub logs: Mutex<VecDeque<LogEntry>>,
    pub active_config: Mutex<ActiveConfig>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            engine_child: Mutex::new(None),
            proxy_handle: Mutex::new(None),
            duckdb_connection: None,
            logs: Mutex::new(VecDeque::with_capacity(MAX_LOG_ENTRIES)),
            active_config: Mutex::new(ActiveConfig {
                proxy_port: 9379,
                internal_serve_port: 19379,
                backend: "cpu".to_string(),
                ..ActiveConfig::default()
            }),
        }
    }
}

impl AppState {
    pub fn push_log(&self, entry: LogEntry) {
        let mut logs = self.logs.lock().expect("log buffer lock is poisoned");
        if logs.len() == MAX_LOG_ENTRIES {
            logs.pop_front();
        }
        logs.push_back(entry);
    }
}
