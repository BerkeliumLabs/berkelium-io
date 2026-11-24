"""Contract tests for CORS_ALLOW_ORIGINS middleware."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app
from backend.tests.conftest import FakeEngine


def _build_client(tmp_path: Path, models_dir: Path, origins: list[str]) -> TestClient:
    cdir = tmp_path / "cache"
    cdir.mkdir(exist_ok=True)
    cfg = Settings(
        litert_models_dir=models_dir,
        litert_cache_dir=cdir,
        litert_backend="cpu",
        litert_mtp="off",
        analytics_db_path=tmp_path / "analytics.duckdb",
        cors_allow_origins=origins,
    )
    manager = EngineManager(cfg, engine_factory=lambda *_args: FakeEngine())
    app = create_app(settings=cfg, engine_manager=manager, start_background_load=False)
    return TestClient(app)


def test_cors_preflight_allows_configured_origin(tmp_path: Path, models_dir: Path) -> None:
    with _build_client(tmp_path, models_dir, ["http://localhost:3000"]) as client:
        res = client.options(
            "/v1/chat/completions",
            headers={
                "Origin": "http://localhost:3000",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == "http://localhost:3000"
        allowed_headers = res.headers.get("access-control-allow-headers", "").lower()
        assert "authorization" in allowed_headers
        assert "content-type" in allowed_headers


def test_cors_preflight_omits_unlisted_origin(tmp_path: Path, models_dir: Path) -> None:
    with _build_client(tmp_path, models_dir, ["http://localhost:3000"]) as client:
        res = client.options(
            "/v1/chat/completions",
            headers={
                "Origin": "https://evil.example.com",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert "access-control-allow-origin" not in res.headers
