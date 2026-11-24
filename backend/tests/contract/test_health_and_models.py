"""Contract tests for /health, /v1/models, and OpenAI error envelopes."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app


def test_health_ready_and_request_id_echo(client: TestClient) -> None:
    resp = client.get("/health", headers={"X-Request-ID": "req_custom_42"})
    assert resp.status_code == 200
    assert resp.headers["X-Request-ID"] == "req_custom_42"
    body = resp.json()
    assert body["status"] == "ready"
    assert body["active_model"] == "gemma-4-test"
    assert body["backend"] == "cpu"
    assert body["models_count"] >= 1


def test_health_no_model_state(tmp_path: Path) -> None:
    empty_models = tmp_path / "empty_models"
    empty_models.mkdir()
    cfg = Settings(litert_models_dir=empty_models, litert_cache_dir=tmp_path / "cache")
    app = create_app(settings=cfg, start_background_load=True)
    with TestClient(app) as tc:
        resp = tc.get("/health")
        assert resp.status_code == 200
        assert resp.json()["status"] == "no_model"
        assert resp.json()["models_count"] == 0
        assert resp.json()["embeddings"]["available"] is False


def test_models_list_and_get(client: TestClient) -> None:
    resp = client.get("/v1/models")
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["object"] == "list"
    assert len(payload["data"]) == 1
    assert payload["data"][0]["id"] == "gemma-4-test"
    assert payload["data"][0]["kind"] == "chat"
    assert payload["data"][0]["loaded"] is True

    one = client.get("/v1/models/gemma-4-test")
    assert one.status_code == 200
    assert one.json()["id"] == "gemma-4-test"
    assert one.json()["kind"] == "chat"


def test_model_not_found_uses_openai_error_envelope(client: TestClient) -> None:
    resp = client.get("/v1/models/does-not-exist")
    assert resp.status_code == 404
    err = resp.json()["error"]
    assert err["type"] == "invalid_request_error"
    assert err["code"] == "model_not_found"
    assert err["param"] == "model"


def test_engine_load_error_returns_503_on_health(tmp_path: Path) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "broken.litertlm").write_bytes(b"bad")
    cfg = Settings(
        litert_models_dir=mdir, litert_cache_dir=tmp_path / "cache", litert_backend="cpu"
    )

    def boom(*_args):
        raise RuntimeError("corrupt model file")

    manager = EngineManager(cfg, engine_factory=boom)
    app = create_app(settings=cfg, engine_manager=manager, start_background_load=True)
    with TestClient(app) as tc:
        resp = tc.get("/health")
        assert resp.status_code == 503
        assert resp.json()["status"] == "error"
        assert "corrupt model file" in resp.json()["error"]
