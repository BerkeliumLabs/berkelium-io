"""Contract tests for platform-guarded model management and OpenAI model separation."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.factory import create_app


def _make_client(tmp_path: Path) -> tuple[TestClient, Path]:
    models_dir = tmp_path / "models"
    cache_dir = tmp_path / "cache"
    models_dir.mkdir(parents=True, exist_ok=True)
    cfg = Settings(litert_models_dir=models_dir, litert_cache_dir=cache_dir, require_api_auth=False)
    app = create_app(settings=cfg, start_background_load=False)
    return TestClient(app), models_dir


def _parse_sse(body: str) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    for line in body.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[len("data: ") :]))
    return events


def test_platform_model_routes_require_auth_and_permission(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc, _ = _make_client(tmp_path)
    with tc:
        # Unauthenticated -> 401
        assert tc.get("/api/platform/models/downloaded").status_code == 401
        assert tc.post("/api/platform/models/download", json={"repo_id": "google/demo"}).status_code == 401
        assert tc.delete("/api/platform/models/demo.litertlm").status_code == 401

        # Developer and unknown roles lacking models:manage -> 403
        for denied_role in ("guest", "developer"):
            bad_role_token = make_jwt_token(role=denied_role)
            resp = tc.get(
                "/api/platform/models/downloaded",
                headers={"Authorization": f"Bearer {bad_role_token}"},
            )
            assert resp.status_code == 403
            cat_resp = tc.get(
                "/api/platform/models/catalog",
                headers={"Authorization": f"Bearer {bad_role_token}"},
            )
            assert cat_resp.status_code == 403

        # Public /health and decoupled /v1/models remain accessible without platform auth
        assert tc.get("/health").status_code == 200
        assert tc.get("/v1/models").status_code == 200


def test_download_endpoint_streams_sse_progress(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    def fake_hf_hub_download(**kwargs: Any) -> str:
        bar = kwargs["tqdm_class"](total=100, desc="demo.litertlm")
        bar.update(40)
        bar.update(60)
        bar.close()
        out = Path(kwargs["local_dir"]) / kwargs["filename"]
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"model-bytes")
        return str(out)

    monkeypatch.setattr("backend.app.services.model_download.hf_hub_download", fake_hf_hub_download)
    tc, models_dir = _make_client(tmp_path)
    token = make_jwt_token(role="admin")

    with tc:
        resp = tc.post(
            "/api/platform/models/download",
            json={
                "repo_id": "litert-community/gemma-4-E2B-it-litert-lm",
                "filename": "gemma-4-E2B-it.litertlm",
            },
            headers={"Authorization": f"Bearer {token}"},
        )
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith("text/event-stream")
        events = _parse_sse(resp.text)
        assert events[0]["event"] == "started"
        assert any(e["event"] == "progress" and e["percent"] == 40.0 for e in events)
        assert events[-1]["event"] == "completed"
        assert (models_dir / "gemma-4-E2B-it.litertlm").is_file()


def test_catalog_and_allowlist_rejection(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc, _ = _make_client(tmp_path)
    token = make_jwt_token(role="admin")
    headers = {"Authorization": f"Bearer {token}"}
    with tc:
        cat = tc.get("/api/platform/models/catalog", headers=headers)
        assert cat.status_code == 200
        items = cat.json()["data"]
        assert len(items) == 3
        assert {item["id"] for item in items} == {
            "gemma-4-e2b-it",
            "gemma-4-e4b-it",
            "embeddinggemma-2-740m",
        }
        emb_item = next(i for i in items if i["id"] == "embeddinggemma-2-740m")
        assert emb_item["kind"] == "embedding"

        unlisted = tc.post(
            "/api/platform/models/download",
            json={"repo_id": "google/demo", "filename": "demo.litertlm"},
            headers=headers,
        )
        assert unlisted.status_code == 400
        assert unlisted.json()["error"]["code"] == "model_not_allowed"


def test_download_endpoint_rejects_invalid_repo_and_traversal(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc, _ = _make_client(tmp_path)
    token = make_jwt_token(role="admin")
    headers = {"Authorization": f"Bearer {token}"}
    with tc:
        bad_repo = tc.post(
            "/api/platform/models/download",
            json={"repo_id": "../evil"},
            headers=headers,
        )
        assert bad_repo.status_code == 400
        assert bad_repo.json()["error"]["param"] == "repo_id"

        bad_file = tc.post(
            "/api/platform/models/download",
            json={"repo_id": "google/demo", "filename": "../../etc/passwd"},
            headers=headers,
        )
        assert bad_file.status_code == 400
        assert bad_file.json()["error"]["param"] == "filename"


def test_list_downloaded_models_endpoint(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc, models_dir = _make_client(tmp_path)
    token = make_jwt_token(role="superadmin")
    headers = {"Authorization": f"Bearer {token}"}
    with tc:
        empty_resp = tc.get("/api/platform/models/downloaded", headers=headers)
        assert empty_resp.status_code == 200
        assert empty_resp.json()["object"] == "list"
        assert empty_resp.json()["data"] == []

        (models_dir / "alpha.litertlm").write_bytes(b"0123456789")
        (models_dir / ".huggingface").mkdir()
        (models_dir / ".huggingface" / "ignored.txt").write_bytes(b"x")

        populated = tc.get("/api/platform/models/downloaded", headers=headers)
        assert populated.status_code == 200
        data = populated.json()["data"]
        assert len(data) == 1
        assert data[0]["id"] == "alpha.litertlm"
        assert data[0]["size_bytes"] == 10
        assert data[0]["loaded"] is False

        # Ensure OpenAI-compatible GET /v1/models still works
        openai_list = tc.get("/v1/models")
        assert openai_list.status_code == 200
        assert openai_list.json()["object"] == "list"


def test_delete_model_endpoint_success_404_and_409(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc, models_dir = _make_client(tmp_path)
    (models_dir / "removable.litertlm").write_bytes(b"bye")
    token = make_jwt_token(role="admin")
    headers = {"Authorization": f"Bearer {token}"}

    with tc:
        # Delete existing unloaded model
        ok = tc.delete("/api/platform/models/removable.litertlm", headers=headers)
        assert ok.status_code == 200
        assert ok.json()["deleted"] is True
        assert not (models_dir / "removable.litertlm").exists()

        # Delete missing model -> 404
        missing = tc.delete("/api/platform/models/removable.litertlm", headers=headers)
        assert missing.status_code == 404
        assert missing.json()["error"]["code"] == "model_not_found"

        # Delete loaded model -> 409
        (models_dir / "loaded.litertlm").write_bytes(b"in-use")
        from backend.app.engine.manager import EngineStatus

        tc.app.state.engine_manager._status = EngineStatus(  # type: ignore[attr-defined]
            state="ready", active_model="loaded"
        )
        conflict = tc.delete("/api/platform/models/loaded.litertlm", headers=headers)
        assert conflict.status_code == 409
        assert conflict.json()["error"]["code"] == "model_in_use"
        assert (models_dir / "loaded.litertlm").exists()
