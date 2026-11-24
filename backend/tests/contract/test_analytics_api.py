"""Contract tests for inference telemetry capture and analytics API endpoints."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.core.auth import AuthenticatedUser
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app


def _make_analytics_client(
    tmp_path: Path,
    models_dir: Path,
    fake_engine: object,
) -> TestClient:
    cdir = tmp_path / "cache"
    cdir.mkdir(exist_ok=True)
    cfg = Settings(
        litert_models_dir=models_dir,
        litert_cache_dir=cdir,
        litert_backend="cpu",
        litert_mtp="off",
        analytics_db_path=tmp_path / "analytics.duckdb",
        analytics_retention_days=90,
        better_auth_secret="test-secret-000000000000000000000000",
        require_api_auth=False,
    )
    manager = EngineManager(cfg, engine_factory=lambda *_args: fake_engine)  # type: ignore[arg-type, return-value]
    app = create_app(cfg, engine_manager=manager, start_background_load=True)
    return TestClient(app)


def test_chat_completions_records_non_streaming_streaming_and_errors(
    tmp_path: Path,
    models_dir: Path,
    fake_engine: object,
) -> None:
    with _make_analytics_client(tmp_path, models_dir, fake_engine) as client:
        # 1. Non-streaming anonymous request
        resp1 = client.post(
            "/v1/chat/completions",
            json={"model": "gemma-4-test", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp1.status_code == 200

        # 2. Streaming anonymous request
        with client.stream(
            "POST",
            "/v1/chat/completions",
            json={"model": "gemma-4-test", "stream": True, "messages": [{"role": "user", "content": "hi"}]},
        ) as resp2:
            assert resp2.status_code == 200
            _ = list(resp2.iter_lines())

        # 3. Failing request (unknown model -> 404)
        resp3 = client.post(
            "/v1/chat/completions",
            json={"model": "nonexistent-model", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp3.status_code == 404

        asyncio.run(client.app.state.analytics_store.flush())  # type: ignore[attr-defined]

        headers = {
            "X-Internal-Secret": "test-secret-000000000000000000000000",
            "X-Analytics-User-Id": "admin-1",
            "X-Analytics-User-Role": "admin",
        }
        ov = client.get("/v1/analytics/overview", headers=headers)
        assert ov.status_code == 200
        body = ov.json()
        assert body["summary"]["total_requests"] == 3
        assert body["summary"]["success_count"] == 2
        assert body["summary"]["error_count"] == 1
        assert body["summary"]["success_rate"] == 66.67
        assert body["summary"]["failure_rate"] == 33.33
        assert body["summary"]["avg_ttft_ms"] is not None

        models = client.get("/v1/analytics/models?model_id=gemma-4-test", headers=headers)
        assert models.status_code == 200
        assert len(models.json()["models"]) == 2


def test_tenants_analytics_enforces_developer_scope(
    tmp_path: Path,
    models_dir: Path,
    fake_engine: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with _make_analytics_client(tmp_path, models_dir, fake_engine) as client:
        async def _fake_verify(_token: str) -> AuthenticatedUser:
            return AuthenticatedUser(
                id="dev-1",
                email="dev@example.com",
                name="Dev",
                role="developer",
                tenant_id="tenant-a",
                auth_method="api_key",
                api_key_id="key-a",
            )

        monkeypatch.setattr(client.app.state.api_key_verifier, "verify", _fake_verify)  # type: ignore[attr-defined]

        resp = client.post(
            "/v1/chat/completions",
            headers={"Authorization": "Bearer bk_live_test"},
            json={"model": "gemma-4-test", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp.status_code == 200

        asyncio.run(client.app.state.analytics_store.flush())  # type: ignore[attr-defined]

        dev_headers = {
            "X-Internal-Secret": "test-secret-000000000000000000000000",
            "X-Analytics-User-Id": "dev-1",
            "X-Analytics-User-Role": "developer",
            "X-Analytics-Allowed-Tenants": "tenant-a",
        }
        forbidden = client.get("/v1/analytics/tenants?tenant_id=tenant-b", headers=dev_headers)
        assert forbidden.status_code == 403

        allowed = client.get("/v1/analytics/tenants?tenant_id=tenant-a", headers=dev_headers)
        assert allowed.status_code == 200
        data = allowed.json()
        assert data["summary"]["total_requests"] == 1
        assert data["api_keys"][0]["api_key_id"] == "key-a"
        assert data["recent_requests"]["total"] == 1
