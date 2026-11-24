"""Opt-in integration tests against a real .litertlm model (run with: pytest -m model)."""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

from backend.app.config import get_settings
from backend.app.factory import create_app


@pytest.mark.model
def test_real_model_chat_completion() -> None:
    cfg = get_settings()
    if not any(cfg.litert_models_dir.glob("*.litertlm")) and not os.environ.get(
        "LITERT_MODEL_PATH"
    ):
        pytest.skip("No .litertlm model available in backend/static/models/")

    app = create_app(settings=cfg, start_background_load=True)
    with TestClient(app) as tc:
        models = tc.get("/v1/models").json()["data"]
        model_id = models[0]["id"]
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": model_id,
                "messages": [{"role": "user", "content": "Reply with one word: hello."}],
                "max_tokens": 32,
            },
        )
        assert resp.status_code == 200
        assert resp.json()["choices"][0]["message"]["content"]
