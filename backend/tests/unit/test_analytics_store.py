"""Unit tests for the DuckDB AnalyticsStore."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

from backend.app.schemas.analytics import InferenceEventRecord
from backend.app.services.analytics_store import AnalyticsStore


def _make_event(
    event_id: str,
    *,
    ts: datetime | None = None,
    model_id: str = "gemma-3-1b",
    status: str = "success",
    http_status: int = 200,
    stream: bool = False,
    prompt_tokens: int = 10,
    completion_tokens: int = 20,
    reasoning_tokens: int = 0,
    latency_ms: float = 100.0,
    ttft_ms: float | None = None,
    tokens_per_sec: float = 50.0,
    user_id: str | None = "user-1",
    tenant_id: str | None = "tenant-1",
    api_key_id: str | None = "key-1",
    auth_method: str = "api_key",
) -> InferenceEventRecord:
    return InferenceEventRecord(
        event_id=event_id,
        timestamp=ts or datetime.now(timezone.utc),
        model_id=model_id,
        status="success" if status == "success" else "error",
        http_status=http_status,
        error_type="model_not_found" if status == "error" else None,
        stream=stream,
        prompt_tokens=prompt_tokens,
        completion_tokens=completion_tokens,
        reasoning_tokens=reasoning_tokens,
        total_tokens=prompt_tokens + completion_tokens,
        latency_ms=latency_ms,
        ttft_ms=ttft_ms,
        tokens_per_sec=tokens_per_sec,
        user_id=user_id,
        tenant_id=tenant_id,
        api_key_id=api_key_id,
        auth_method="api_key" if auth_method == "api_key" else "jwt",
    )


def test_empty_store_zero_division_safety(tmp_path: Path) -> None:
    store = AnalyticsStore(tmp_path / "analytics.duckdb")
    store.initialize()
    try:
        now = datetime.now(timezone.utc)
        res = store.query_overview_sync(now - timedelta(days=7), now)
        assert res.summary.total_requests == 0
        assert res.summary.success_rate == 0.0
        assert res.summary.failure_rate == 0.0
        assert res.summary.p95_latency_ms == 0.0
        assert res.summary.avg_ttft_ms is None
        assert res.timeseries == []
        assert res.top_models == []
    finally:
        store._conn.close()  # type: ignore[union-attr]


def test_overview_models_and_tenants_aggregations(tmp_path: Path) -> None:
    store = AnalyticsStore(tmp_path / "analytics.duckdb")
    store.initialize()
    try:
        now = datetime.now(timezone.utc)
        events = [
            _make_event("e1", ts=now - timedelta(hours=2), model_id="m1", latency_ms=100.0),
            _make_event(
                "e2",
                ts=now - timedelta(hours=1),
                model_id="m1",
                latency_ms=200.0,
                stream=True,
                ttft_ms=40.0,
            ),
            _make_event(
                "e3",
                ts=now - timedelta(minutes=30),
                model_id="m2",
                status="error",
                http_status=404,
                latency_ms=300.0,
                prompt_tokens=0,
                completion_tokens=0,
                tokens_per_sec=0.0,
            ),
            _make_event(
                "e4",
                ts=now - timedelta(minutes=10),
                model_id="m2",
                tenant_id="tenant-2",
                api_key_id="key-2",
                latency_ms=400.0,
            ),
        ]
        for ev in events:
            store.write_event_sync(ev)

        overview = store.query_overview_sync(now - timedelta(hours=24), now)
        assert overview.range.granularity == "hour"
        assert overview.summary.total_requests == 4
        assert overview.summary.success_count == 3
        assert overview.summary.error_count == 1
        assert overview.summary.success_rate == 75.0
        assert overview.summary.failure_rate == 25.0
        assert overview.summary.p95_latency_ms > 300.0
        assert overview.summary.avg_ttft_ms == 40.0

        models = store.query_models_sync(now - timedelta(hours=24), now, model_id="m1")
        assert len(models.models) == 2
        m1_row = next(m for m in models.models if m.model_id == "m1")
        assert m1_row.success_rate == 100.0
        assert m1_row.failure_rate == 0.0

        t1 = store.query_tenants_sync(
            now - timedelta(hours=24),
            now,
            tenant_id="tenant-1",
            allowed_tenant_ids=["tenant-1"],
        )
        assert t1.summary.total_requests == 3
        assert len(t1.api_keys) == 1
        assert t1.api_keys[0].api_key_id == "key-1"
        assert t1.recent_requests.total == 3
    finally:
        store._conn.close()  # type: ignore[union-attr]


def test_retention_purge_deletes_only_expired(tmp_path: Path) -> None:
    store = AnalyticsStore(tmp_path / "analytics.duckdb", retention_days=30)
    store.initialize()
    try:
        now = datetime.now(timezone.utc)
        store.write_event_sync(_make_event("old", ts=now - timedelta(days=45)))
        store.write_event_sync(_make_event("recent", ts=now - timedelta(days=5)))

        purged = store.purge_expired_events(30)
        assert purged == 1

        overview = store.query_overview_sync(now - timedelta(days=90), now)
        assert overview.summary.total_requests == 1
    finally:
        store._conn.close()  # type: ignore[union-attr]


def test_write_failure_does_not_raise(tmp_path: Path) -> None:
    store = AnalyticsStore(tmp_path / "analytics.duckdb")
    # Intentionally do not initialize _conn
    store.write_event_sync(_make_event("e1"))
    assert store.purge_expired_events(30) == 0
