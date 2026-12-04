use std::path::Path;
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::Mutex;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use chrono::{DateTime, NaiveDateTime, Utc};
use rusqlite::{Connection, params, params_from_iter, types::Value};
#[cfg(test)]
use rusqlite::OpenFlags;
use serde::{Deserialize, Serialize};

use crate::state::AppState;

const WRITER_CHANNEL_CAPACITY: usize = 2048;
const WRITER_BATCH_LIMIT: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyticsFilters {
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub model: Option<String>,
    pub endpoint: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct AnalyticsTotals {
    pub requests: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
    pub avg_latency_ms: f64,
    pub error_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalyticsBucket {
    pub bucket_start: String,
    pub requests: i64,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub avg_latency_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
pub struct LatencyPercentiles {
    pub p50_ms: f64,
    pub p95_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LatencyHistogramBucket {
    pub label: String,
    pub min_ms: f64,
    pub max_ms: Option<f64>,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnalyticsResult {
    pub totals: AnalyticsTotals,
    pub buckets: Vec<AnalyticsBucket>,
    pub rows: Vec<RequestTelemetry>,
    pub total_rows: i64,
    pub latency_percentiles: LatencyPercentiles,
    pub latency_histogram: Vec<LatencyHistogramBucket>,
    pub available_models: Vec<String>,
    pub available_endpoints: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RequestTelemetry {
    pub id: String,
    pub timestamp: DateTime<Utc>,
    pub endpoint: String,
    pub model: Option<String>,
    pub status_code: i32,
    pub latency_ms: f64,
    pub ttft_ms: Option<f64>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
    pub total_tokens: i64,
    pub is_streaming: bool,
    pub client_type: String,
    pub error_message: Option<String>,
}

enum WriterMsg {
    Row(RequestTelemetry),
    #[allow(dead_code)]
    Flush(mpsc::Sender<()>),
    Shutdown(mpsc::Sender<()>),
}

pub struct AnalyticsStore {
    read_conn: Mutex<Connection>,
    writer_tx: SyncSender<WriterMsg>,
    writer_handle: Mutex<Option<JoinHandle<()>>>,
}

fn configure_conn(conn: &Connection, enable_wal: bool) -> Result<(), String> {
    let pragmas = if enable_wal {
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;"
    } else {
        "PRAGMA busy_timeout = 5000;"
    };
    conn.execute_batch(pragmas)
        .map_err(|e| format!("failed to configure SQLite pragmas: {e}"))
}

impl AnalyticsStore {
    /// Opens (or creates) the SQLite database at `db_path`, initializes the
    /// `request_telemetry` schema, and spawns the dedicated writer thread.
    pub fn open(db_path: &Path) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                format!(
                    "failed to create analytics directory `{}`: {e}",
                    parent.display()
                )
            })?;
        }

        let write_conn = Connection::open(db_path)
            .map_err(|e| format!("failed to open SQLite at `{}`: {e}", db_path.display()))?;
        configure_conn(&write_conn, true)?;
        init_schema(&write_conn)?;

        let read_conn = Connection::open(db_path).map_err(|e| {
            format!(
                "failed to open SQLite read connection at `{}`: {e}",
                db_path.display()
            )
        })?;
        configure_conn(&read_conn, false)?;

        Self::spawn_writer(write_conn, read_conn)
    }

    /// Opens a shared-cache in-memory SQLite store for unit tests.
    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let uri = format!(
            "file:memdb_{}?mode=memory&cache=shared",
            uuid::Uuid::new_v4()
        );
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_CREATE
            | OpenFlags::SQLITE_OPEN_URI;
        let write_conn = Connection::open_with_flags(&uri, flags)
            .map_err(|e| format!("failed to open in-memory SQLite: {e}"))?;
        configure_conn(&write_conn, false)?;
        init_schema(&write_conn)?;

        let read_conn = Connection::open_with_flags(&uri, flags)
            .map_err(|e| format!("failed to open in-memory SQLite read connection: {e}"))?;
        configure_conn(&read_conn, false)?;

        Self::spawn_writer(write_conn, read_conn)
    }

    fn spawn_writer(write_conn: Connection, read_conn: Connection) -> Result<Self, String> {
        let (writer_tx, writer_rx) = mpsc::sync_channel::<WriterMsg>(WRITER_CHANNEL_CAPACITY);
        let handle = thread::Builder::new()
            .name("sqlite-writer".to_string())
            .spawn(move || writer_loop(write_conn, writer_rx))
            .map_err(|e| format!("failed to spawn SQLite writer thread: {e}"))?;

        Ok(Self {
            read_conn: Mutex::new(read_conn),
            writer_tx,
            writer_handle: Mutex::new(Some(handle)),
        })
    }

    /// Enqueues one telemetry row without blocking the caller.
    /// Drops the row and logs if the writer channel is full or closed.
    pub fn record(&self, row: RequestTelemetry) {
        match self.writer_tx.try_send(WriterMsg::Row(row)) {
            Ok(()) => {}
            Err(TrySendError::Full(_)) => {
                eprintln!("[analytics] writer queue full; dropping telemetry row");
            }
            Err(TrySendError::Disconnected(_)) => {
                eprintln!("[analytics] writer thread disconnected; dropping telemetry row");
            }
        }
    }

    /// Waits up to `timeout` for all currently queued rows to be committed.
    #[cfg(test)]
    pub fn flush(&self, timeout: Duration) -> bool {
        let (ack_tx, ack_rx) = mpsc::channel();
        if self.writer_tx.send(WriterMsg::Flush(ack_tx)).is_err() {
            return false;
        }
        ack_rx.recv_timeout(timeout).is_ok()
    }

    /// Signals the writer thread to drain pending rows and exit, waiting up to `timeout`.
    pub fn shutdown(&self, timeout: Duration) {
        let (ack_tx, ack_rx) = mpsc::channel();
        if self.writer_tx.send(WriterMsg::Shutdown(ack_tx)).is_ok() {
            let _ = ack_rx.recv_timeout(timeout);
        }
        if let Some(handle) = self
            .writer_handle
            .lock()
            .expect("writer handle lock poisoned")
            .take()
        {
            let _ = handle.join();
        }
    }

    #[cfg(test)]
    pub fn read_connection(&self) -> &Mutex<Connection> {
        &self.read_conn
    }

    pub fn query_analytics(
        &self,
        filters: &AnalyticsFilters,
        page: u32,
        page_size: u32,
    ) -> Result<AnalyticsResult, String> {
        let conn = self.read_conn.lock().expect("read conn lock poisoned");
        query_analytics_with_conn(&conn, filters, page, page_size)
    }

    pub fn latest_model(&self) -> Result<Option<String>, String> {
        let conn = self.read_conn.lock().expect("read conn lock poisoned");
        let mut stmt = conn
            .prepare(
                "SELECT model FROM request_telemetry
                 WHERE model IS NOT NULL AND TRIM(model) != ''
                 ORDER BY timestamp DESC
                 LIMIT 1",
            )
            .map_err(|e| format!("prepare latest model query failed: {e}"))?;
        let mut rows = stmt
            .query([])
            .map_err(|e| format!("latest model query failed: {e}"))?;
        match rows.next().map_err(|e| format!("latest model row failed: {e}"))? {
            Some(row) => row
                .get::<_, Option<String>>(0)
                .map_err(|e| format!("latest model decode failed: {e}")),
            None => Ok(None),
        }
    }
}

fn normalize_bound(raw: &str, is_end: bool) -> String {
    let trimmed = raw.trim();
    if trimmed.len() == 10 && trimmed.chars().nth(4) == Some('-') && trimmed.chars().nth(7) == Some('-') {
        if is_end {
            format!("{trimmed} 23:59:59.999999")
        } else {
            format!("{trimmed} 00:00:00")
        }
    } else {
        trimmed.trim_end_matches('Z').replace('T', " ")
    }
}

fn should_use_hourly_buckets(filters: &AnalyticsFilters) -> bool {
    let (Some(start), Some(end)) = (&filters.start_date, &filters.end_date) else {
        return false;
    };
    let s_norm = normalize_bound(start, false);
    let e_norm = normalize_bound(end, true);
    let Ok(s_dt) = chrono::NaiveDateTime::parse_from_str(&s_norm, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(&s_norm, "%Y-%m-%d %H:%M:%S%.f"))
    else {
        return false;
    };
    let Ok(e_dt) = chrono::NaiveDateTime::parse_from_str(&e_norm, "%Y-%m-%d %H:%M:%S")
        .or_else(|_| chrono::NaiveDateTime::parse_from_str(&e_norm, "%Y-%m-%d %H:%M:%S%.f"))
    else {
        return false;
    };
    e_dt.signed_duration_since(s_dt) <= chrono::Duration::hours(48)
}

fn build_where_clause(filters: &AnalyticsFilters) -> (String, Vec<Value>) {
    let mut clauses = Vec::new();
    let mut values = Vec::new();

    if let Some(start) = filters.start_date.as_deref().filter(|s| !s.trim().is_empty()) {
        clauses.push("timestamp >= ?".to_string());
        values.push(Value::Text(normalize_bound(start, false)));
    }
    if let Some(end) = filters.end_date.as_deref().filter(|s| !s.trim().is_empty()) {
        clauses.push("timestamp <= ?".to_string());
        values.push(Value::Text(normalize_bound(end, true)));
    }
    if let Some(model) = filters.model.as_deref().filter(|s| !s.trim().is_empty()) {
        clauses.push("model = ?".to_string());
        values.push(Value::Text(model.trim().to_string()));
    }
    if let Some(endpoint) = filters.endpoint.as_deref().filter(|s| !s.trim().is_empty()) {
        clauses.push("endpoint = ?".to_string());
        values.push(Value::Text(endpoint.trim().to_string()));
    }

    if clauses.is_empty() {
        (String::new(), values)
    } else {
        (format!("WHERE {}", clauses.join(" AND ")), values)
    }
}

pub fn query_analytics_with_conn(
    conn: &Connection,
    filters: &AnalyticsFilters,
    page: u32,
    page_size: u32,
) -> Result<AnalyticsResult, String> {
    let (where_sql, base_params) = build_where_clause(filters);

    let summary_sql = format!(
        "SELECT
            COUNT(*),
            COALESCE(SUM(prompt_tokens), 0),
            COALESCE(SUM(completion_tokens), 0),
            COALESCE(SUM(total_tokens), 0),
            COALESCE(AVG(latency_ms), 0.0),
            COALESCE(AVG(CASE WHEN status_code >= 400 THEN 1.0 ELSE 0.0 END), 0.0),
            COALESCE(SUM(CASE WHEN latency_ms < 100.0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN latency_ms >= 100.0 AND latency_ms < 500.0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN latency_ms >= 500.0 AND latency_ms < 1000.0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN latency_ms >= 1000.0 AND latency_ms < 3000.0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN latency_ms >= 3000.0 AND latency_ms < 10000.0 THEN 1 ELSE 0 END), 0),
            COALESCE(SUM(CASE WHEN latency_ms >= 10000.0 THEN 1 ELSE 0 END), 0)
         FROM request_telemetry {where_sql}"
    );
    let (totals, latency_histogram) = conn
        .query_row(&summary_sql, params_from_iter(base_params.iter()), |r| {
            let totals = AnalyticsTotals {
                requests: r.get(0)?,
                prompt_tokens: r.get(1)?,
                completion_tokens: r.get(2)?,
                total_tokens: r.get(3)?,
                avg_latency_ms: r.get(4)?,
                error_rate: r.get(5)?,
            };
            let counts = [
                r.get::<_, i64>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, i64>(9)?,
                r.get::<_, i64>(10)?,
                r.get::<_, i64>(11)?,
            ];
            let mut histogram = empty_latency_histogram();
            for (bucket, count) in histogram.iter_mut().zip(counts) {
                bucket.count = count;
            }
            Ok((totals, histogram))
        })
        .map_err(|e| format!("analytics summary query failed: {e}"))?;

    let (available_models, available_endpoints) = query_filter_options(conn)?;

    let total_rows = totals.requests;
    if total_rows == 0 {
        return Ok(AnalyticsResult {
            totals,
            buckets: Vec::new(),
            rows: Vec::new(),
            total_rows: 0,
            latency_percentiles: LatencyPercentiles::default(),
            latency_histogram: empty_latency_histogram(),
            available_models,
            available_endpoints,
        });
    }

    let latency_percentiles = LatencyPercentiles {
        p50_ms: query_quantile(conn, &where_sql, &base_params, total_rows, 0.50)?,
        p95_ms: query_quantile(conn, &where_sql, &base_params, total_rows, 0.95)?,
    };

    let bucket_expr = if should_use_hourly_buckets(filters) {
        "strftime('%Y-%m-%dT%H:00:00Z', timestamp)"
    } else {
        "strftime('%Y-%m-%dT00:00:00Z', timestamp)"
    };
    let buckets_sql = format!(
        "SELECT
            {bucket_expr},
            COUNT(*),
            COALESCE(SUM(prompt_tokens), 0),
            COALESCE(SUM(completion_tokens), 0),
            COALESCE(AVG(latency_ms), 0.0)
         FROM request_telemetry {where_sql}
         GROUP BY 1
         ORDER BY 1 ASC"
    );
    let mut bucket_stmt = conn
        .prepare(&buckets_sql)
        .map_err(|e| format!("prepare buckets query failed: {e}"))?;
    let bucket_iter = bucket_stmt
        .query_map(params_from_iter(base_params.iter()), |r| {
            Ok(AnalyticsBucket {
                bucket_start: r.get(0)?,
                requests: r.get(1)?,
                prompt_tokens: r.get(2)?,
                completion_tokens: r.get(3)?,
                avg_latency_ms: r.get(4)?,
            })
        })
        .map_err(|e| format!("buckets query failed: {e}"))?;
    let mut buckets = Vec::new();
    for item in bucket_iter {
        buckets.push(item.map_err(|e| format!("bucket row decode failed: {e}"))?);
    }

    let safe_page = page.max(1) as i64;
    let safe_size = page_size.clamp(1, 500) as i64;
    let offset = (safe_page - 1) * safe_size;

    let mut row_params = base_params;
    row_params.push(Value::Integer(safe_size));
    row_params.push(Value::Integer(offset));

    let rows_sql = format!(
        "SELECT
            id,
            timestamp,
            endpoint,
            model,
            status_code,
            latency_ms,
            ttft_ms,
            prompt_tokens,
            completion_tokens,
            total_tokens,
            is_streaming,
            client_type,
            error_message
         FROM request_telemetry {where_sql}
         ORDER BY timestamp DESC
         LIMIT ? OFFSET ?"
    );
    let mut row_stmt = conn
        .prepare(&rows_sql)
        .map_err(|e| format!("prepare rows query failed: {e}"))?;
    let row_iter = row_stmt
        .query_map(params_from_iter(row_params.iter()), |r| {
            let ts_str: String = r.get(1)?;
            let timestamp = NaiveDateTime::parse_from_str(&ts_str, "%Y-%m-%d %H:%M:%S%.f")
                .map(|ndt| DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc))
                .or_else(|_| {
                    DateTime::parse_from_rfc3339(&ts_str).map(|dt| dt.with_timezone(&Utc))
                })
                .unwrap_or_else(|_| Utc::now());
            Ok(RequestTelemetry {
                id: r.get(0)?,
                timestamp,
                endpoint: r.get(2)?,
                model: r.get(3)?,
                status_code: r.get(4)?,
                latency_ms: r.get(5)?,
                ttft_ms: r.get(6)?,
                prompt_tokens: r.get(7)?,
                completion_tokens: r.get(8)?,
                total_tokens: r.get(9)?,
                is_streaming: r.get(10)?,
                client_type: r.get(11)?,
                error_message: r.get(12)?,
            })
        })
        .map_err(|e| format!("rows query failed: {e}"))?;

    let mut rows = Vec::new();
    for item in row_iter {
        rows.push(item.map_err(|e| format!("telemetry row decode failed: {e}"))?);
    }

    Ok(AnalyticsResult {
        totals,
        buckets,
        rows,
        total_rows,
        latency_percentiles,
        latency_histogram,
        available_models,
        available_endpoints,
    })
}

fn query_quantile(
    conn: &Connection,
    where_sql: &str,
    base_params: &[Value],
    total_rows: i64,
    quantile: f64,
) -> Result<f64, String> {
    if total_rows <= 0 {
        return Ok(0.0);
    }
    let offset = (((total_rows - 1) as f64) * quantile)
        .round()
        .clamp(0.0, (total_rows - 1) as f64) as i64;
    let mut params = base_params.to_vec();
    params.push(Value::Integer(offset));
    let sql = format!(
        "SELECT latency_ms FROM request_telemetry {where_sql} ORDER BY latency_ms ASC LIMIT 1 OFFSET ?"
    );
    conn.query_row(&sql, params_from_iter(params.iter()), |r| r.get(0))
        .map_err(|e| format!("quantile query failed: {e}"))
}

fn empty_latency_histogram() -> Vec<LatencyHistogramBucket> {
    vec![
        LatencyHistogramBucket {
            label: "<100ms".to_string(),
            min_ms: 0.0,
            max_ms: Some(100.0),
            count: 0,
        },
        LatencyHistogramBucket {
            label: "100-500ms".to_string(),
            min_ms: 100.0,
            max_ms: Some(500.0),
            count: 0,
        },
        LatencyHistogramBucket {
            label: "500ms-1s".to_string(),
            min_ms: 500.0,
            max_ms: Some(1000.0),
            count: 0,
        },
        LatencyHistogramBucket {
            label: "1-3s".to_string(),
            min_ms: 1000.0,
            max_ms: Some(3000.0),
            count: 0,
        },
        LatencyHistogramBucket {
            label: "3-10s".to_string(),
            min_ms: 3000.0,
            max_ms: Some(10000.0),
            count: 0,
        },
        LatencyHistogramBucket {
            label: ">10s".to_string(),
            min_ms: 10000.0,
            max_ms: None,
            count: 0,
        },
    ]
}

fn query_filter_options(conn: &Connection) -> Result<(Vec<String>, Vec<String>), String> {
    let mut stmt = conn
        .prepare("SELECT DISTINCT model, endpoint FROM request_telemetry")
        .map_err(|e| format!("prepare filter options query failed: {e}"))?;
    let iter = stmt
        .query_map([], |r| {
            Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?))
        })
        .map_err(|e| format!("filter options query failed: {e}"))?;

    let mut models = std::collections::BTreeSet::new();
    let mut endpoints = std::collections::BTreeSet::new();
    for item in iter {
        let (m, ep) = item.map_err(|e| format!("filter option decode failed: {e}"))?;
        if let Some(m) = m.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            models.insert(m);
        }
        if let Some(ep) = ep.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
            endpoints.insert(ep);
        }
    }

    Ok((models.into_iter().collect(), endpoints.into_iter().collect()))
}

pub async fn get_analytics(
    state: &AppState,
    filters: AnalyticsFilters,
    page: u32,
    page_size: u32,
) -> Result<AnalyticsResult, String> {
    let store = state
        .analytics
        .lock()
        .expect("analytics lock poisoned")
        .clone();
    let Some(store) = store else {
        return Ok(AnalyticsResult {
            totals: AnalyticsTotals::default(),
            buckets: Vec::new(),
            rows: Vec::new(),
            total_rows: 0,
            latency_percentiles: LatencyPercentiles::default(),
            latency_histogram: empty_latency_histogram(),
            available_models: Vec::new(),
            available_endpoints: Vec::new(),
        });
    };

    tokio::task::spawn_blocking(move || store.query_analytics(&filters, page, page_size))
        .await
        .map_err(|e| format!("analytics query task failed: {e}"))?
}

fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS request_telemetry (
            id TEXT PRIMARY KEY,
            timestamp TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            model TEXT,
            status_code INTEGER NOT NULL,
            latency_ms REAL NOT NULL,
            ttft_ms REAL,
            prompt_tokens INTEGER DEFAULT 0,
            completion_tokens INTEGER DEFAULT 0,
            total_tokens INTEGER DEFAULT 0,
            is_streaming INTEGER NOT NULL,
            client_type TEXT DEFAULT 'external',
            error_message TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_telemetry_ts ON request_telemetry(timestamp);
        CREATE INDEX IF NOT EXISTS idx_telemetry_latency ON request_telemetry(latency_ms);
        "#,
    )
    .map_err(|e| format!("failed to initialize request_telemetry schema: {e}"))
}

fn writer_loop(conn: Connection, rx: Receiver<WriterMsg>) {
    let mut batch: Vec<RequestTelemetry> = Vec::with_capacity(WRITER_BATCH_LIMIT);

    loop {
        let first = match rx.recv() {
            Ok(msg) => msg,
            Err(_) => break,
        };

        let mut flush_ack: Option<mpsc::Sender<()>> = None;
        let mut shutdown_ack: Option<mpsc::Sender<()>> = None;

        match first {
            WriterMsg::Row(row) => batch.push(row),
            WriterMsg::Flush(ack) => flush_ack = Some(ack),
            WriterMsg::Shutdown(ack) => shutdown_ack = Some(ack),
        }

        while batch.len() < WRITER_BATCH_LIMIT {
            match rx.try_recv() {
                Ok(WriterMsg::Row(row)) => batch.push(row),
                Ok(WriterMsg::Flush(ack)) => {
                    flush_ack = Some(ack);
                    break;
                }
                Ok(WriterMsg::Shutdown(ack)) => {
                    shutdown_ack = Some(ack);
                    break;
                }
                Err(_) => break,
            }
        }

        if !batch.is_empty() {
            if let Err(e) = insert_batch(&conn, &batch) {
                eprintln!("[analytics] failed to write telemetry batch ({} rows): {e}", batch.len());
            }
            batch.clear();
        }

        if let Some(ack) = flush_ack {
            let _ = ack.send(());
        }

        if let Some(ack) = shutdown_ack {
            // Drain any remaining queued rows before exiting.
            while let Ok(msg) = rx.try_recv() {
                if let WriterMsg::Row(row) = msg {
                    batch.push(row);
                }
            }
            if !batch.is_empty() {
                if let Err(e) = insert_batch(&conn, &batch) {
                    eprintln!("[analytics] failed to flush final telemetry batch: {e}");
                }
                batch.clear();
            }
            let _ = ack.send(());
            break;
        }
    }
}

fn insert_batch(conn: &Connection, rows: &[RequestTelemetry]) -> Result<(), String> {
    conn.execute_batch("BEGIN TRANSACTION;")
        .map_err(|e| format!("begin transaction failed: {e}"))?;

    let result = (|| -> Result<(), String> {
        let mut stmt = conn
            .prepare(
                "INSERT INTO request_telemetry (
                    id, timestamp, endpoint, model, status_code, latency_ms, ttft_ms,
                    prompt_tokens, completion_tokens, total_tokens, is_streaming, client_type, error_message
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| format!("prepare insert failed: {e}"))?;

        for row in rows {
            let ts = row.timestamp.format("%Y-%m-%d %H:%M:%S%.6f").to_string();
            stmt.execute(params![
                row.id,
                ts,
                row.endpoint,
                row.model,
                row.status_code,
                row.latency_ms,
                row.ttft_ms,
                row.prompt_tokens,
                row.completion_tokens,
                row.total_tokens,
                row.is_streaming,
                row.client_type,
                row.error_message,
            ])
            .map_err(|e| format!("insert row `{}` failed: {e}", row.id))?;
        }
        Ok(())
    })();

    match result {
        Ok(()) => conn
            .execute_batch("COMMIT;")
            .map_err(|e| format!("commit failed: {e}")),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK;");
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_row(id: &str) -> RequestTelemetry {
        RequestTelemetry {
            id: id.to_string(),
            timestamp: Utc::now(),
            endpoint: "/v1/chat/completions".to_string(),
            model: Some("gemma-3".to_string()),
            status_code: 200,
            latency_ms: 42.5,
            ttft_ms: Some(12.3),
            prompt_tokens: 10,
            completion_tokens: 20,
            total_tokens: 30,
            is_streaming: false,
            client_type: "external".to_string(),
            error_message: None,
        }
    }

    #[test]
    fn open_creates_parent_directories_and_records_rows() {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("nested").join("io").join("analytics.db");
        assert!(!db_path.parent().unwrap().exists());

        let store = AnalyticsStore::open(&db_path).unwrap();
        assert!(db_path.exists());

        store.record(sample_row("req-1"));
        assert!(store.flush(Duration::from_secs(2)));

        let conn = store.read_connection().lock().unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM request_telemetry", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);

        let (model, tokens): (Option<String>, i64) = conn
            .query_row(
                "SELECT model, total_tokens FROM request_telemetry WHERE id = 'req-1'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(model.as_deref(), Some("gemma-3"));
        assert_eq!(tokens, 30);

        drop(conn);
        store.shutdown(Duration::from_secs(2));
    }

    #[test]
    fn record_never_panics_or_blocks_after_shutdown() {
        let store = AnalyticsStore::open_in_memory().unwrap();
        store.shutdown(Duration::from_secs(2));
        // Channel is disconnected; record must drop gracefully without blocking or panicking.
        store.record(sample_row("req-after-shutdown"));
    }

    #[test]
    fn get_analytics_filters_buckets_pagination_and_empty_results() {
        let store = AnalyticsStore::open_in_memory().unwrap();

        let ts1 = DateTime::parse_from_rfc3339("2026-11-20T10:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let ts2 = DateTime::parse_from_rfc3339("2026-11-20T11:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let ts3 = DateTime::parse_from_rfc3339("2026-11-22T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc);

        let mut r1 = sample_row("r1");
        r1.timestamp = ts1;
        r1.model = Some("gemma-3".to_string());
        r1.endpoint = "/v1/chat/completions".to_string();
        r1.latency_ms = 100.0;

        let mut r2 = sample_row("r2");
        r2.timestamp = ts2;
        r2.model = Some("embeddinggemma".to_string());
        r2.endpoint = "/v1/embeddings".to_string();
        r2.status_code = 502;
        r2.latency_ms = 200.0;
        r2.prompt_tokens = 5;
        r2.completion_tokens = 0;
        r2.total_tokens = 5;

        let mut r3 = sample_row("r3");
        r3.timestamp = ts3;
        r3.model = Some("gemma-3".to_string());
        r3.endpoint = "/v1/chat/completions".to_string();
        r3.latency_ms = 300.0;

        store.record(r1);
        store.record(r2);
        store.record(r3);
        assert!(store.flush(Duration::from_secs(2)));

        // Date range filter (<= 2 days => hourly buckets)
        let nov20 = store
            .query_analytics(
                &AnalyticsFilters {
                    start_date: Some("2026-11-20".to_string()),
                    end_date: Some("2026-11-20".to_string()),
                    model: None,
                    endpoint: None,
                },
                1,
                10,
            )
            .unwrap();
        assert_eq!(nov20.totals.requests, 2);
        assert_eq!(nov20.buckets.len(), 2);
        assert_eq!(nov20.rows[0].id, "r2"); // newest first
        assert_eq!(nov20.rows[1].id, "r1");
        assert!((nov20.totals.error_rate - 0.5).abs() < 1e-6);

        // Model + endpoint filter + pagination
        let gemma = store
            .query_analytics(
                &AnalyticsFilters {
                    start_date: None,
                    end_date: None,
                    model: Some("gemma-3".to_string()),
                    endpoint: Some("/v1/chat/completions".to_string()),
                },
                1,
                1,
            )
            .unwrap();
        assert_eq!(gemma.total_rows, 2);
        assert_eq!(gemma.rows.len(), 1);
        assert_eq!(gemma.rows[0].id, "r3");

        // Empty result returns zeros, not error
        let empty = store
            .query_analytics(
                &AnalyticsFilters {
                    start_date: None,
                    end_date: None,
                    model: Some("nonexistent".to_string()),
                    endpoint: None,
                },
                1,
                25,
            )
            .unwrap();
        assert_eq!(empty.total_rows, 0);
        assert_eq!(empty.totals.requests, 0);
        assert!(empty.buckets.is_empty());
        assert!(empty.rows.is_empty());

        store.shutdown(Duration::from_secs(2));
    }

    #[test]
    fn get_analytics_handles_100k_rows_under_500ms() {
        let store = AnalyticsStore::open_in_memory().unwrap();
        {
            let conn = store.read_connection().lock().unwrap();
            conn.execute_batch(
                "WITH RECURSIVE cnt(i) AS (
                    SELECT 0
                    UNION ALL
                    SELECT i + 1 FROM cnt WHERE i < 99999
                 )
                 INSERT INTO request_telemetry
                 SELECT
                    'id-' || i,
                    strftime('%Y-%m-%d %H:%M:%f', '2026-11-01 00:00:00', '+' || (i % 1000) || ' minutes'),
                    '/v1/chat/completions',
                    CASE WHEN i % 2 = 0 THEN 'gemma-3' ELSE 'qwen-2.5' END,
                    200,
                    25.0,
                    5.0,
                    10,
                    20,
                    30,
                    1,
                    'external',
                    NULL
                 FROM cnt;",
            )
            .unwrap();
        }

        let started = std::time::Instant::now();
        let res = store
            .query_analytics(
                &AnalyticsFilters {
                    start_date: None,
                    end_date: None,
                    model: Some("gemma-3".to_string()),
                    endpoint: None,
                },
                1,
                50,
            )
            .unwrap();
        let elapsed = started.elapsed();
        assert_eq!(res.total_rows, 50_000);
        assert_eq!(res.rows.len(), 50);
        assert!(
            elapsed < Duration::from_millis(500),
            "100k-row get_analytics took {elapsed:?} (limit 500ms)"
        );

        store.shutdown(Duration::from_secs(2));
    }

    #[test]
    fn get_analytics_computes_percentiles_histogram_and_latest_model() {
        let store = AnalyticsStore::open_in_memory().unwrap();
        let latencies = [50.0, 200.0, 750.0, 1500.0, 5000.0, 12000.0];
        for (idx, lat) in latencies.iter().enumerate() {
            let model = if idx == 5 { "gemma-4-E2B-it" } else { "qwen-2.5" };
            store.record(RequestTelemetry {
                id: format!("lat-{idx}"),
                timestamp: DateTime::parse_from_rfc3339("2026-11-30T10:00:00Z")
                    .unwrap()
                    .with_timezone(&Utc)
                    + chrono::Duration::seconds(idx as i64),
                endpoint: "/v1/chat/completions".to_string(),
                model: Some(model.to_string()),
                status_code: 200,
                latency_ms: *lat,
                ttft_ms: Some(20.0),
                prompt_tokens: 10,
                completion_tokens: 20,
                total_tokens: 30,
                is_streaming: false,
                client_type: "external".to_string(),
                error_message: None,
            });
        }
        assert!(store.flush(Duration::from_secs(2)));

        let res = store
            .query_analytics(
                &AnalyticsFilters {
                    start_date: None,
                    end_date: None,
                    model: None,
                    endpoint: None,
                },
                1,
                10,
            )
            .unwrap();

        assert_eq!(res.latency_histogram.len(), 6);
        assert_eq!(res.latency_histogram[0].count, 1); // <100ms
        assert_eq!(res.latency_histogram[1].count, 1); // 100-500ms
        assert_eq!(res.latency_histogram[2].count, 1); // 500ms-1s
        assert_eq!(res.latency_histogram[3].count, 1); // 1-3s
        assert_eq!(res.latency_histogram[4].count, 1); // 3-10s
        assert_eq!(res.latency_histogram[5].count, 1); // >10s
        assert!(res.latency_percentiles.p50_ms >= 750.0);
        assert!(res.latency_percentiles.p95_ms >= 5000.0);
        assert_eq!(
            res.available_models,
            vec!["gemma-4-E2B-it".to_string(), "qwen-2.5".to_string()]
        );
        assert_eq!(
            res.available_endpoints,
            vec!["/v1/chat/completions".to_string()]
        );
        assert_eq!(
            store.latest_model().unwrap().as_deref(),
            Some("gemma-4-E2B-it")
        );

        store.shutdown(Duration::from_secs(2));
    }
}
