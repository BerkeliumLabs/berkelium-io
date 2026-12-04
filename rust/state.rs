use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tokio::process::Child;

use crate::analytics::AnalyticsStore;
use crate::events::{EventBus, ServerEvent};
use crate::logs::{LogLevel, LogSource};
use crate::proxy::ProxyController;

pub const MAX_LOG_ENTRIES: usize = 5_000;
pub const DEFAULT_INTERNAL_SERVE_PORT: u16 = 19379;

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum EngineLifecycleState {
    Stopped,
    Starting,
    Running,
    AttachedExternal,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum EngineOrigin {
    None,
    Managed,
    External,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EngineStatus {
    pub state: EngineLifecycleState,
    pub origin: EngineOrigin,
    pub port: u16,
    pub error: Option<String>,
}

impl Default for EngineStatus {
    fn default() -> Self {
        Self {
            state: EngineLifecycleState::Stopped,
            origin: EngineOrigin::None,
            port: DEFAULT_INTERNAL_SERVE_PORT,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum ProxyLifecycleState {
    Stopped,
    Running,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ProxyStatus {
    pub state: ProxyLifecycleState,
    pub port: u16,
    pub error: Option<String>,
}

impl Default for ProxyStatus {
    fn default() -> Self {
        Self {
            state: ProxyLifecycleState::Stopped,
            port: 9379,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub enum DuckdbLifecycleState {
    Uninitialized,
    Ready,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DuckdbStatus {
    pub state: DuckdbLifecycleState,
    pub path: Option<String>,
    pub error: Option<String>,
}

impl Default for DuckdbStatus {
    fn default() -> Self {
        Self {
            state: DuckdbLifecycleState::Uninitialized,
            path: None,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LogEntry {
    pub seq: u64,
    pub timestamp: chrono::DateTime<chrono::Utc>,
    pub stream: String,
    pub level: LogLevel,
    pub source: LogSource,
    pub line: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ModelJobKind {
    Pull,
    Import,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ModelJobState {
    Idle,
    Running,
    Succeeded,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelJobStatus {
    pub job_id: Option<String>,
    pub kind: Option<ModelJobKind>,
    pub state: ModelJobState,
    pub target: Option<String>,
    pub progress_pct: Option<f32>,
    pub logs: Vec<String>,
    pub error: Option<String>,
    pub auth_error: bool,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
}

impl Default for ModelJobStatus {
    fn default() -> Self {
        Self {
            job_id: None,
            kind: None,
            state: ModelJobState::Idle,
            target: None,
            progress_pct: None,
            logs: Vec::new(),
            error: None,
            auth_error: false,
            started_at: None,
            finished_at: None,
        }
    }
}

pub struct ActiveModelJobHandle {
    pub job_id: String,
    pub pid: Option<u32>,
    pub cancel_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

pub struct AppState {
    pub events: EventBus,
    pub ui_port: AtomicU16,
    pub dialog_open: AtomicBool,
    pub engine_lifecycle_lock: tokio::sync::Mutex<()>,
    pub engine_child: Mutex<Option<Child>>,
    pub engine_status: Mutex<EngineStatus>,
    pub proxy: ProxyController,
    pub analytics: Mutex<Option<Arc<AnalyticsStore>>>,
    pub duckdb_status: Mutex<DuckdbStatus>,
    pub logs: Mutex<VecDeque<LogEntry>>,
    pub log_seq: AtomicU64,
    pub active_config: Mutex<ActiveConfig>,
    pub started_config_hash: Mutex<Option<u64>>,
    pub system_specs: Mutex<Option<crate::sysinfo_probe::SystemSpecs>>,
    pub runtime_sysinfo: Mutex<sysinfo::System>,
    pub session_hf_token: Mutex<Option<String>>,
    pub install_lock: tokio::sync::Mutex<()>,
    pub resolved_tools: Mutex<HashMap<String, PathBuf>>,
    pub model_job_status: Mutex<ModelJobStatus>,
    pub model_job_handle: Mutex<Option<ActiveModelJobHandle>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            events: EventBus::default(),
            ui_port: AtomicU16::new(4173),
            dialog_open: AtomicBool::new(false),
            engine_lifecycle_lock: tokio::sync::Mutex::new(()),
            engine_child: Mutex::new(None),
            engine_status: Mutex::new(EngineStatus::default()),
            proxy: ProxyController::new(DEFAULT_INTERNAL_SERVE_PORT),
            analytics: Mutex::new(None),
            duckdb_status: Mutex::new(DuckdbStatus::default()),
            logs: Mutex::new(VecDeque::with_capacity(MAX_LOG_ENTRIES)),
            log_seq: AtomicU64::new(1),
            active_config: Mutex::new(ActiveConfig {
                proxy_port: 9379,
                internal_serve_port: DEFAULT_INTERNAL_SERVE_PORT,
                backend: "cpu".to_string(),
                ..ActiveConfig::default()
            }),
            started_config_hash: Mutex::new(None),
            system_specs: Mutex::new(None),
            runtime_sysinfo: Mutex::new(sysinfo::System::new_with_specifics(
                sysinfo::RefreshKind::nothing()
                    .with_cpu(sysinfo::CpuRefreshKind::nothing().with_cpu_usage())
                    .with_memory(sysinfo::MemoryRefreshKind::everything()),
            )),
            session_hf_token: Mutex::new(None),
            install_lock: tokio::sync::Mutex::new(()),
            resolved_tools: Mutex::new(HashMap::new()),
            model_job_status: Mutex::new(ModelJobStatus::default()),
            model_job_handle: Mutex::new(None),
        }
    }
}

impl AppState {
    /// Appends a pre-redacted log line to the bounded ring buffer, assigning a monotonic
    /// `seq` under the buffer lock so buffer order always matches `seq` order.
    pub fn push_log_entry(
        &self,
        source: LogSource,
        stream: &str,
        line: impl Into<String>,
    ) -> LogEntry {
        let line = line.into();
        let level = crate::logs::infer_level(stream, &line);
        let mut logs = self.logs.lock().expect("log buffer lock is poisoned");
        let seq = self.log_seq.fetch_add(1, Ordering::Relaxed);
        let entry = LogEntry {
            seq,
            timestamp: chrono::Utc::now(),
            stream: stream.to_string(),
            level,
            source,
            line,
        };
        if logs.len() == MAX_LOG_ENTRIES {
            logs.pop_front();
        }
        logs.push_back(entry.clone());
        entry
    }

    /// Ingests a pre-redacted CLI log line into the ring buffer and emits `litert-log`.
    pub fn ingest_log(
        &self,
        source: LogSource,
        stream: &str,
        line: impl Into<String>,
    ) -> LogEntry {
        let entry = self.push_log_entry(source, stream, line);
        self.events.emit(ServerEvent::LitertLog(entry.clone()));
        entry
    }

    pub fn set_engine_status(&self, status: EngineStatus) {
        let mut guard = self
            .engine_status
            .lock()
            .expect("engine status lock is poisoned");
        *guard = status;
    }

    pub fn get_engine_status(&self) -> EngineStatus {
        self.engine_status
            .lock()
            .expect("engine status lock is poisoned")
            .clone()
    }
}
