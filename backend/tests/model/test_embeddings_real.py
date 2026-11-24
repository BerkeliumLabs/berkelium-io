"""Opt-in integration tests against a real embedding .litertlm model (run with: pytest -m model)."""

from __future__ import annotations

import math

import pytest
from fastapi.testclient import TestClient

from backend.app.config import get_settings
from backend.app.engine.registry import ModelRegistry
from backend.app.factory import create_app


@pytest.mark.model
def test_real_embedding_model_determinism_and_norm() -> None:
    cfg = get_settings()
    reg = ModelRegistry(models_dir=cfg.litert_models_dir, default_model_path=cfg.litert_model_path)
    emb_models = [m for m in reg.list_models() if m.kind == "embedding"]
    if not emb_models:
        pytest.skip("No embedding .litertlm model available in backend/static/models/")

    model_id = emb_models[0].id
    app = create_app(settings=cfg, start_background_load=False)
    with TestClient(app) as tc:
        r1 = tc.post("/v1/embeddings", json={"model": model_id, "input": "hello world"})
        r2 = tc.post("/v1/embeddings", json={"model": model_id, "input": "hello world"})
        assert r1.status_code == 200
        assert r2.status_code == 200
        v1 = r1.json()["data"][0]["embedding"]
        v2 = r2.json()["data"][0]["embedding"]
        dot = sum(a * b for a, b in zip(v1, v2, strict=True))
        n1 = math.sqrt(sum(a * a for a in v1))
        n2 = math.sqrt(sum(b * b for b in v2))
        cos_sim = dot / (n1 * n2)
        assert cos_sim >= 0.9999

        r_dim = tc.post(
            "/v1/embeddings",
            json={"model": model_id, "input": "hello world", "dimensions": 128},
        )
        assert r_dim.status_code == 200
        v_dim = r_dim.json()["data"][0]["embedding"]
        assert len(v_dim) == 128
        norm_dim = math.sqrt(sum(x * x for x in v_dim))
        assert abs(norm_dim - 1.0) <= 1e-3
