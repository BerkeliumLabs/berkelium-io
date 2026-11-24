"""Embedded DuckDB analytics store with non-blocking async ingestion."""

from __future__ import annotations

import asyncio
import contextlib
import logging
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

import duckdb

from backend.app.schemas.analytics import (
    AnalyticsRange,
    AnalyticsSummary,
    ApiKeyAnalyticsRow,
    InferenceEventItem,
    InferenceEventRecord,
    ModelAnalyticsRow,
    ModelsAnalyticsResponse,
    OverviewAnalyticsResponse,
    PaginatedInferenceEvents,
    TenantsAnalyticsResponse,
    TimeSeriesBucket,
    TopModelSummary,
)

logger = logging.getLogger("berkelium.analytics.store")

_CREATE_TABLE_SQL = """
CREATE TABLE IF NOT EXISTS inference_events (
    event_id          VARCHAR PRIMARY KEY,
    timestamp         TIMESTAMP NOT NULL,
    model_id          VARCHAR NOT NULL,
    status            VARCHAR NOT NULL,
    http_status       INTEGER NOT NULL,
    error_type        VARCHAR,
    stream            BOOLEAN NOT NULL,
    prompt_tokens     INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    reasoning_tokens  INTEGER NOT NULL DEFAULT 0,
    total_tokens      INTEGER NOT NULL DEFAULT 0,
    latency_ms        DOUBLE NOT NULL DEFAULT 0.0,
    ttft_ms           DOUBLE,
    tokens_per_sec    DOUBLE NOT NULL DEFAULT 0.0,
    user_id           VARCHAR,
    tenant_id         VARCHAR,
    api_key_id        VARCHAR,
    auth_method       VARCHAR NOT NULL
);
"""

_CREATE_INDEXES_SQL = (
    "CREATE INDEX IF NOT EXISTS idx_inference_events_ts ON inference_events (timestamp);",
    "CREATE INDEX IF NOT EXISTS idx_inference_events_model_ts ON inference_events (model_id, timestamp);",
    "CREATE INDEX IF NOT EXISTS idx_inference_events_tenant_ts ON inference_events (tenant_id, timestamp);",
)

_INSERT_EVENT_SQL = """
INSERT OR IGNORE INTO inference_events (
    event_id, timestamp, model_id, status, http_status, error_type, stream,
    prompt_tokens, completion_tokens, reasoning_tokens, total_tokens,
    latency_ms, ttft_ms, tokens_per_sec, user_id, tenant_id, api_key_id, auth_method
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_utc_naive(dt: datetime) -> datetime:
    return _ensure_utc(dt).replace(tzinfo=None)


def _resolve_granularity(start: datetime, end: datetime) -> Literal["hour", "day"]:
    delta = end - start
    return "hour" if delta <= timedelta(hours=48) else "day"


def _event_to_tuple(ev: InferenceEventRecord) -> tuple[Any, ...]:
    return (
        ev.event_id,
        _to_utc_naive(ev.timestamp),
        ev.model_id,
        ev.status,
        ev.http_status,
        ev.error_type,
        ev.stream,
        ev.prompt_tokens,
        ev.completion_tokens,
        ev.reasoning_tokens,
        ev.total_tokens,
        ev.latency_ms,
        ev.ttft_ms,
        ev.tokens_per_sec,
        ev.user_id,
        ev.tenant_id,
        ev.api_key_id,
        ev.auth_method,
    )


class AnalyticsStore:
    """Thread-safe embedded DuckDB store with an async background write queue."""

    def __init__(self, db_path: Path | str, retention_days: int = 90) -> None:
        self.db_path = str(db_path)
        self.retention_days = retention_days
        self._lock = threading.RLock()
        self._conn: duckdb.DuckDBPyConnection | None = None
        self._queue: asyncio.Queue[InferenceEventRecord] = asyncio.Queue(maxsize=10_000)
        self._writer_task: asyncio.Task[None] | None = None
        self._retention_task: asyncio.Task[None] | None = None
        self._closed = False

    def initialize(self) -> None:
        """Open DuckDB connection and ensure schema exists."""
        try:
            if self.db_path != ":memory:":
                Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
            with self._lock:
                self._conn = duckdb.connect(self.db_path)
                self._conn.execute(_CREATE_TABLE_SQL)
                for idx_sql in _CREATE_INDEXES_SQL:
                    self._conn.execute(idx_sql)
            logger.info("Analytics DuckDB store initialized at %s", self.db_path)
        except Exception as exc:
            logger.exception("Failed to initialize Analytics DuckDB at %s: %s", self.db_path, exc)
            with self._lock:
                self._conn = None

    async def start(self) -> None:
        """Initialize DB, purge expired records, and start background writer."""
        await asyncio.to_thread(self.initialize)
        await asyncio.to_thread(self.purge_expired_events, self.retention_days)
        self._closed = False
        self._writer_task = asyncio.create_task(self._writer_loop(), name="analytics-writer")
        self._retention_task = asyncio.create_task(self._retention_loop(), name="analytics-retention")

    async def close(self) -> None:
        """Flush queued events and close the DuckDB connection."""
        self._closed = True
        if self._retention_task is not None:
            self._retention_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._retention_task
            self._retention_task = None

        if self._writer_task is not None:
            self._writer_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._writer_task
            self._writer_task = None

        await self.flush()
        with self._lock:
            if self._conn is not None:
                self._conn.close()
                self._conn = None
        logger.info("Analytics DuckDB store closed.")

    def enqueue_event(self, event: InferenceEventRecord) -> None:
        """Queue an inference event without blocking the caller."""
        if self._closed:
            return
        try:
            self._queue.put_nowait(event)
        except asyncio.QueueFull:
            logger.warning("Analytics event queue full; dropping event %s", event.event_id)

    async def flush(self) -> int:
        """Drain all queued events and persist them in a single batch."""
        batch: list[InferenceEventRecord] = []
        while not self._queue.empty():
            try:
                batch.append(self._queue.get_nowait())
            except asyncio.QueueEmpty:
                break
        if not batch:
            return 0
        await asyncio.to_thread(self._write_batch_sync, batch)
        return len(batch)

    def write_event_sync(self, event: InferenceEventRecord) -> None:
        """Persist a single event synchronously (useful for tests or fallback)."""
        self._write_batch_sync([event])

    def _write_batch_sync(self, batch: list[InferenceEventRecord]) -> None:
        rows = [_event_to_tuple(ev) for ev in batch]
        with self._lock:
            if self._conn is None:
                return
            try:
                self._conn.executemany(_INSERT_EVENT_SQL, rows)
            except Exception as exc:
                logger.exception("Failed to persist %d analytics events: %s", len(rows), exc)

    async def _writer_loop(self) -> None:
        while True:
            first = await self._queue.get()
            batch = [first]
            while len(batch) < 100 and not self._queue.empty():
                try:
                    batch.append(self._queue.get_nowait())
                except asyncio.QueueEmpty:
                    break
            await asyncio.to_thread(self._write_batch_sync, batch)

    async def _retention_loop(self) -> None:
        while True:
            await asyncio.sleep(6 * 3600)
            await asyncio.to_thread(self.purge_expired_events, self.retention_days)

    def purge_expired_events(self, retention_days: int | None = None) -> int:
        """Delete events older than ``retention_days`` and return deleted count."""
        days = retention_days if retention_days is not None else self.retention_days
        cutoff = _to_utc_naive(datetime.now(timezone.utc) - timedelta(days=days))
        with self._lock:
            if self._conn is None:
                return 0
            try:
                row = self._conn.execute(
                    "SELECT COUNT(*) FROM inference_events WHERE timestamp < ?",
                    [cutoff],
                ).fetchone()
                count = int(row[0]) if row else 0
                if count > 0:
                    self._conn.execute(
                        "DELETE FROM inference_events WHERE timestamp < ?",
                        [cutoff],
                    )
                    logger.info("Purged %d expired analytics events older than %d days", count, days)
                return count
            except Exception as exc:
                logger.exception("Failed to purge expired analytics events: %s", exc)
                return 0

    @staticmethod
    def _build_scope_where(
        start: datetime,
        end: datetime,
        *,
        model_id: str | None = None,
        tenant_id: str | None = None,
        api_key_id: str | None = None,
        allowed_tenant_ids: list[str] | None = None,
        fallback_user_id: str | None = None,
    ) -> tuple[str, list[Any]]:
        clauses = ["timestamp >= ?", "timestamp <= ?"]
        params: list[Any] = [_to_utc_naive(start), _to_utc_naive(end)]

        if model_id:
            clauses.append("model_id = ?")
            params.append(model_id)
        if tenant_id:
            clauses.append("tenant_id = ?")
            params.append(tenant_id)
        if api_key_id:
            clauses.append("api_key_id = ?")
            params.append(api_key_id)

        if allowed_tenant_ids is not None:
            if allowed_tenant_ids and fallback_user_id:
                placeholders = ", ".join(["?"] * len(allowed_tenant_ids))
                clauses.append(f"(tenant_id IN ({placeholders}) OR user_id = ?)")
                params.extend(allowed_tenant_ids)
                params.append(fallback_user_id)
            elif allowed_tenant_ids:
                placeholders = ", ".join(["?"] * len(allowed_tenant_ids))
                clauses.append(f"tenant_id IN ({placeholders})")
                params.extend(allowed_tenant_ids)
            elif fallback_user_id:
                clauses.append("user_id = ?")
                params.append(fallback_user_id)
            else:
                clauses.append("1 = 0")

        return " AND ".join(clauses), params

    def _query_summary_sync(self, where_sql: str, params: list[Any]) -> AnalyticsSummary:
        sql = f"""
        SELECT
            COUNT(*) AS total_requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success_count,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
            COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
            COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
            COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms,
            COALESCE(quantile_cont(latency_ms, 0.95), 0.0) AS p95_latency_ms,
            AVG(ttft_ms) AS avg_ttft_ms,
            COALESCE(
                AVG(CASE WHEN status = 'success' AND tokens_per_sec > 0 THEN tokens_per_sec END),
                0.0
            ) AS avg_tokens_per_sec
        FROM inference_events
        WHERE {where_sql}
        """
        with self._lock:
            if self._conn is None:
                return AnalyticsSummary()
            row = self._conn.execute(sql, params).fetchone()
        if not row or int(row[0]) == 0:
            return AnalyticsSummary()
        total = int(row[0])
        success = int(row[1])
        error = int(row[2])
        return AnalyticsSummary(
            total_requests=total,
            success_count=success,
            error_count=error,
            success_rate=round((success * 100.0) / total, 2),
            failure_rate=round((error * 100.0) / total, 2),
            prompt_tokens=int(row[3]),
            completion_tokens=int(row[4]),
            reasoning_tokens=int(row[5]),
            total_tokens=int(row[6]),
            avg_latency_ms=round(float(row[7]), 2),
            p95_latency_ms=round(float(row[8]), 2),
            avg_ttft_ms=round(float(row[9]), 2) if row[9] is not None else None,
            avg_tokens_per_sec=round(float(row[10]), 2),
        )

    def _query_timeseries_sync(
        self,
        where_sql: str,
        params: list[Any],
        granularity: Literal["hour", "day"],
    ) -> list[TimeSeriesBucket]:
        interval = "1 hour" if granularity == "hour" else "1 day"
        sql = f"""
        SELECT
            time_bucket(INTERVAL '{interval}', timestamp) AS bucket,
            COUNT(*) AS total_requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success_count,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
            COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
            COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms
        FROM inference_events
        WHERE {where_sql}
        GROUP BY bucket
        ORDER BY bucket ASC
        """
        with self._lock:
            if self._conn is None:
                return []
            rows = self._conn.execute(sql, params).fetchall()
        return [
            TimeSeriesBucket(
                bucket=_ensure_utc(r[0]),
                total_requests=int(r[1]),
                success_count=int(r[2]),
                error_count=int(r[3]),
                prompt_tokens=int(r[4]),
                completion_tokens=int(r[5]),
                total_tokens=int(r[6]),
                avg_latency_ms=round(float(r[7]), 2),
            )
            for r in rows
        ]

    def query_overview_sync(
        self,
        start: datetime,
        end: datetime,
        *,
        allowed_tenant_ids: list[str] | None = None,
        fallback_user_id: str | None = None,
    ) -> OverviewAnalyticsResponse:
        """Query overall summary KPIs, time-series buckets, and top models."""
        s_utc = _ensure_utc(start)
        e_utc = _ensure_utc(end)
        granularity = _resolve_granularity(s_utc, e_utc)
        where_sql, params = self._build_scope_where(
            s_utc,
            e_utc,
            allowed_tenant_ids=allowed_tenant_ids,
            fallback_user_id=fallback_user_id,
        )
        summary = self._query_summary_sync(where_sql, params)
        timeseries = self._query_timeseries_sync(where_sql, params, granularity)

        top_sql = f"""
        SELECT
            model_id,
            COUNT(*) AS total_requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success_count,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms
        FROM inference_events
        WHERE {where_sql}
        GROUP BY model_id
        ORDER BY total_requests DESC
        LIMIT 5
        """
        with self._lock:
            top_rows = self._conn.execute(top_sql, params).fetchall() if self._conn else []

        top_models = []
        for r in top_rows:
            total = int(r[1])
            succ = int(r[2])
            err = int(r[3])
            top_models.append(
                TopModelSummary(
                    model_id=str(r[0]),
                    total_requests=total,
                    success_rate=round((succ * 100.0) / total, 2) if total else 0.0,
                    failure_rate=round((err * 100.0) / total, 2) if total else 0.0,
                    total_tokens=int(r[4]),
                    avg_latency_ms=round(float(r[5]), 2),
                )
            )

        return OverviewAnalyticsResponse(
            range=AnalyticsRange(start=s_utc, end=e_utc, granularity=granularity),
            summary=summary,
            timeseries=timeseries,
            top_models=top_models,
        )

    def query_models_sync(
        self,
        start: datetime,
        end: datetime,
        *,
        model_id: str | None = None,
        allowed_tenant_ids: list[str] | None = None,
        fallback_user_id: str | None = None,
    ) -> ModelsAnalyticsResponse:
        """Query per-model metrics and optional isolated model time-series."""
        s_utc = _ensure_utc(start)
        e_utc = _ensure_utc(end)
        granularity = _resolve_granularity(s_utc, e_utc)

        list_where, list_params = self._build_scope_where(
            s_utc,
            e_utc,
            allowed_tenant_ids=allowed_tenant_ids,
            fallback_user_id=fallback_user_id,
        )
        models_sql = f"""
        SELECT
            model_id,
            COUNT(*) AS total_requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success_count,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
            COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
            COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
            COALESCE(SUM(reasoning_tokens), 0) AS reasoning_tokens,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms,
            COALESCE(quantile_cont(latency_ms, 0.95), 0.0) AS p95_latency_ms,
            AVG(ttft_ms) AS avg_ttft_ms,
            COALESCE(
                AVG(CASE WHEN status = 'success' AND tokens_per_sec > 0 THEN tokens_per_sec END),
                0.0
            ) AS avg_tokens_per_sec
        FROM inference_events
        WHERE {list_where}
        GROUP BY model_id
        ORDER BY total_requests DESC
        """
        with self._lock:
            rows = self._conn.execute(models_sql, list_params).fetchall() if self._conn else []

        models: list[ModelAnalyticsRow] = []
        for r in rows:
            total = int(r[1])
            succ = int(r[2])
            err = int(r[3])
            models.append(
                ModelAnalyticsRow(
                    model_id=str(r[0]),
                    total_requests=total,
                    success_count=succ,
                    error_count=err,
                    success_rate=round((succ * 100.0) / total, 2) if total else 0.0,
                    failure_rate=round((err * 100.0) / total, 2) if total else 0.0,
                    prompt_tokens=int(r[4]),
                    completion_tokens=int(r[5]),
                    reasoning_tokens=int(r[6]),
                    total_tokens=int(r[7]),
                    avg_latency_ms=round(float(r[8]), 2),
                    p95_latency_ms=round(float(r[9]), 2),
                    avg_ttft_ms=round(float(r[10]), 2) if r[10] is not None else None,
                    avg_tokens_per_sec=round(float(r[11]), 2),
                )
            )

        ts_where, ts_params = self._build_scope_where(
            s_utc,
            e_utc,
            model_id=model_id,
            allowed_tenant_ids=allowed_tenant_ids,
            fallback_user_id=fallback_user_id,
        )
        timeseries = self._query_timeseries_sync(ts_where, ts_params, granularity)

        return ModelsAnalyticsResponse(
            range=AnalyticsRange(start=s_utc, end=e_utc, granularity=granularity),
            models=models,
            timeseries=timeseries,
        )

    def query_tenants_sync(
        self,
        start: datetime,
        end: datetime,
        *,
        tenant_id: str | None = None,
        api_key_id: str | None = None,
        allowed_tenant_ids: list[str] | None = None,
        fallback_user_id: str | None = None,
        limit: int = 25,
        offset: int = 0,
    ) -> TenantsAnalyticsResponse:
        """Query tenant/API-key summary, API key breakdown, and paginated request logs."""
        s_utc = _ensure_utc(start)
        e_utc = _ensure_utc(end)
        granularity = _resolve_granularity(s_utc, e_utc)
        where_sql, params = self._build_scope_where(
            s_utc,
            e_utc,
            tenant_id=tenant_id,
            api_key_id=api_key_id,
            allowed_tenant_ids=allowed_tenant_ids,
            fallback_user_id=fallback_user_id,
        )
        summary = self._query_summary_sync(where_sql, params)
        timeseries = self._query_timeseries_sync(where_sql, params, granularity)

        keys_sql = f"""
        SELECT
            api_key_id,
            tenant_id,
            COUNT(*) AS total_requests,
            COALESCE(SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END), 0) AS success_count,
            COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS error_count,
            COALESCE(SUM(total_tokens), 0) AS total_tokens,
            COALESCE(AVG(latency_ms), 0.0) AS avg_latency_ms,
            MAX(timestamp) AS last_used_at
        FROM inference_events
        WHERE {where_sql}
        GROUP BY api_key_id, tenant_id
        ORDER BY total_requests DESC
        """
        count_sql = f"SELECT COUNT(*) FROM inference_events WHERE {where_sql}"
        logs_sql = f"""
        SELECT
            event_id, timestamp, model_id, status, http_status, error_type, stream,
            prompt_tokens, completion_tokens, total_tokens, latency_ms, ttft_ms,
            tokens_per_sec, tenant_id, api_key_id, auth_method
        FROM inference_events
        WHERE {where_sql}
        ORDER BY timestamp DESC
        LIMIT ? OFFSET ?
        """

        with self._lock:
            if self._conn is None:
                key_rows = []
                total_row: tuple[Any, ...] | None = (0,)
                log_rows = []
            else:
                key_rows = self._conn.execute(keys_sql, params).fetchall()
                total_row = self._conn.execute(count_sql, params).fetchone()
                log_rows = self._conn.execute(logs_sql, [*params, limit, offset]).fetchall()

        api_keys = []
        for r in key_rows:
            total = int(r[2])
            succ = int(r[3])
            err = int(r[4])
            api_keys.append(
                ApiKeyAnalyticsRow(
                    api_key_id=str(r[0]) if r[0] is not None else None,
                    tenant_id=str(r[1]) if r[1] is not None else None,
                    total_requests=total,
                    success_count=succ,
                    error_count=err,
                    success_rate=round((succ * 100.0) / total, 2) if total else 0.0,
                    failure_rate=round((err * 100.0) / total, 2) if total else 0.0,
                    total_tokens=int(r[5]),
                    avg_latency_ms=round(float(r[6]), 2),
                    last_used_at=_ensure_utc(r[7]) if r[7] is not None else None,
                )
            )

        items = [
            InferenceEventItem(
                event_id=str(r[0]),
                timestamp=_ensure_utc(r[1]),
                model_id=str(r[2]),
                status="success" if r[3] == "success" else "error",
                http_status=int(r[4]),
                error_type=str(r[5]) if r[5] is not None else None,
                stream=bool(r[6]),
                prompt_tokens=int(r[7]),
                completion_tokens=int(r[8]),
                total_tokens=int(r[9]),
                latency_ms=round(float(r[10]), 2),
                ttft_ms=round(float(r[11]), 2) if r[11] is not None else None,
                tokens_per_sec=round(float(r[12]), 2),
                tenant_id=str(r[13]) if r[13] is not None else None,
                api_key_id=str(r[14]) if r[14] is not None else None,
                auth_method=str(r[15]),
            )
            for r in log_rows
        ]
        total_logs = int(total_row[0]) if total_row else 0

        return TenantsAnalyticsResponse(
            range=AnalyticsRange(start=s_utc, end=e_utc, granularity=granularity),
            summary=summary,
            timeseries=timeseries,
            api_keys=api_keys,
            recent_requests=PaginatedInferenceEvents(
                items=items,
                total=total_logs,
                limit=limit,
                offset=offset,
            ),
        )
