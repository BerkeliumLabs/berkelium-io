"""Contract tests for admin-only global runtime settings endpoints."""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.factory import create_app


def _make_client(tmp_path: Path) -> TestClient:
    models_dir = tmp_path / "models"
    cache_dir = tmp_path / "cache"
    models_dir.mkdir(parents=True, exist_ok=True)
    cfg = Settings(
        litert_models_dir=models_dir,
        litert_cache_dir=cache_dir,
        runtime_settings_path=tmp_path / "data" / "runtime_settings.json",
    )
    app = create_app(settings=cfg, start_background_load=False)
    return TestClient(app)


def test_platform_settings_rbac_and_lifecycle(
    tmp_path: Path,
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    tc = _make_client(tmp_path)
    with tc:
        assert tc.get("/api/platform/settings").status_code == 401
        assert tc.put("/api/platform/settings", json={"hf_token": "hf_abc"}).status_code == 401

        dev_token = make_jwt_token(role="developer")
        assert (
            tc.get(
                "/api/platform/settings",
                headers={"Authorization": f"Bearer {dev_token}"},
            ).status_code
            == 403
        )

        admin_token = make_jwt_token(role="admin")
        headers = {"Authorization": f"Bearer {admin_token}"}

        initial = tc.get("/api/platform/settings", headers=headers)
        assert initial.status_code == 200
        assert initial.json() == {"hf_token_configured": False, "hf_token_hint": None}

        secret = "hf_test_secret_token_4242"
        put_resp = tc.put(
            "/api/platform/settings",
            json={"hf_token": secret},
            headers=headers,
        )
        assert put_resp.status_code == 200
        body = put_resp.json()
        assert body["hf_token_configured"] is True
        assert body["hf_token_hint"] == "hf_t...4242"
        assert secret not in put_resp.text

        get_after = tc.get("/api/platform/settings", headers=headers)
        assert get_after.status_code == 200
        assert secret not in get_after.text

        del_resp = tc.delete("/api/platform/settings", headers=headers)
        assert del_resp.status_code == 200
        assert del_resp.json() == {"hf_token_configured": False, "hf_token_hint": None}
