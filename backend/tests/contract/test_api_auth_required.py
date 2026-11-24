"""Contract tests for REQUIRE_API_AUTH enforcement on /v1/* inference endpoints."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app
from backend.tests.conftest import FakeEngine


def _build_client(tmp_path: Path, models_dir: Path, *, require_api_auth: bool) -> TestClient:
    cdir = tmp_path / "cache"
    cdir.mkdir(exist_ok=True)
    cfg = Settings(
        litert_models_dir=models_dir,
        litert_cache_dir=cdir,
        litert_backend="cpu",
        litert_mtp="off",
        analytics_db_path=tmp_path / "analytics.duckdb",
        require_api_auth=require_api_auth,
    )
    manager = EngineManager(cfg, engine_factory=lambda *_args: FakeEngine())
    app = create_app(settings=cfg, engine_manager=manager, start_background_load=True)
    return TestClient(app)


def test_inference_endpoints_require_auth_by_default(tmp_path: Path, models_dir: Path) -> None:
    with _build_client(tmp_path, models_dir, require_api_auth=True) as client:
        health_res = client.get("/health")
        assert health_res.status_code == 200

        models_res = client.get("/v1/models")
        assert models_res.status_code == 401
        assert "error" in models_res.json()

        chat_res = client.post(
            "/v1/chat/completions",
            json={"model": "gemma-4-test", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert chat_res.status_code == 401
        assert "error" in chat_res.json()

        emb_res = client.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": "hello"},
        )
        assert emb_res.status_code == 401
        assert "error" in emb_res.json()


def test_inference_endpoints_open_when_auth_disabled(tmp_path: Path, models_dir: Path) -> None:
    with _build_client(tmp_path, models_dir, require_api_auth=False) as client:
        models_res = client.get("/v1/models")
        assert models_res.status_code == 200
