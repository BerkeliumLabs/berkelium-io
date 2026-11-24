"""Contract tests for ``POST /v1/embeddings``."""

from __future__ import annotations

import base64
import math
import struct
from typing import Any

from fastapi.testclient import TestClient

from backend.tests.conftest import FakeEmbeddingEngine, FakeEngine


def test_embeddings_single_string_float(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
) -> None:
    app, _, fake_emb = app_with_fake_engines
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": "hello world"},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert body["object"] == "list"
    assert body["model"] == "embeddinggemma-2-740m"
    assert len(body["data"]) == 1
    assert body["data"][0]["object"] == "embedding"
    assert body["data"][0]["index"] == 0
    assert isinstance(body["data"][0]["embedding"], list)
    assert len(body["data"][0]["embedding"]) == fake_emb.native_dim
    assert body["usage"]["prompt_tokens"] >= 1
    assert body["usage"]["total_tokens"] == body["usage"]["prompt_tokens"]


def test_embeddings_batch_list_and_base64(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
) -> None:
    app, _, fake_emb = app_with_fake_engines
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/embeddings",
            json={
                "model": "embeddinggemma-2-740m",
                "input": ["first", "second", "third"],
                "encoding_format": "base64",
                "dimensions": 4,
                "user": "user-123",
            },
        )
    assert resp.status_code == 200
    body = resp.json()
    assert [item["index"] for item in body["data"]] == [0, 1, 2]
    for item in body["data"]:
        raw = base64.b64decode(item["embedding"])
        vec = struct.unpack("<4f", raw)
        assert len(vec) == 4
        norm = math.sqrt(sum(x * x for x in vec))
        assert math.isclose(norm, 1.0, rel_tol=1e-4)
    assert len(fake_emb.calls) == 3


def test_embeddings_validation_errors(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
) -> None:
    app, _, _ = app_with_fake_engines
    with TestClient(app) as tc:
        # Empty string
        r1 = tc.post("/v1/embeddings", json={"model": "embeddinggemma-2-740m", "input": ""})
        assert r1.status_code == 400
        assert r1.json()["error"]["type"] == "invalid_request_error"

        # Empty list
        r2 = tc.post("/v1/embeddings", json={"model": "embeddinggemma-2-740m", "input": []})
        assert r2.status_code == 400

        # List with empty string
        r3 = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": ["ok", ""]},
        )
        assert r3.status_code == 400

        # Batch > 2048
        r4 = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": ["x"] * 2049},
        )
        assert r4.status_code == 400

        # Token array rejected cleanly
        r5 = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": [1, 2, 3]},
        )
        assert r5.status_code == 400
        assert r5.json()["error"]["param"] == "input"

        # Invalid encoding_format
        r6 = tc.post(
            "/v1/embeddings",
            json={
                "model": "embeddinggemma-2-740m",
                "input": "hello",
                "encoding_format": "int8",
            },
        )
        assert r6.status_code == 400

        # Non-positive dimensions
        r7 = tc.post(
            "/v1/embeddings",
            json={
                "model": "embeddinggemma-2-740m",
                "input": "hello",
                "dimensions": 0,
            },
        )
        assert r7.status_code == 400


def test_embeddings_do_not_evict_chat_engine(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
) -> None:
    app, fake_chat, fake_emb = app_with_fake_engines
    with TestClient(app) as tc:
        chat_r1 = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "hi"}],
            },
        )
        assert chat_r1.status_code == 200

        emb_r = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": "hello"},
        )
        assert emb_r.status_code == 200

        chat_r2 = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "again"}],
            },
        )
        assert chat_r2.status_code == 200
        assert fake_chat.closed is False
        assert fake_emb.closed is False


def test_embeddings_unavailability_and_chat_guard(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
    test_settings: Any,
    fake_engine: FakeEngine,
) -> None:
    app, _, _ = app_with_fake_engines
    with TestClient(app) as tc:
        # Unknown model -> 404 model_not_found
        r_missing = tc.post(
            "/v1/embeddings",
            json={"model": "does-not-exist", "input": "hi"},
        )
        assert r_missing.status_code == 404
        assert r_missing.json()["error"]["code"] == "model_not_found"

        # Chat model passed to /v1/embeddings -> 400 model_not_embedding
        r_not_emb = tc.post(
            "/v1/embeddings",
            json={"model": "gemma-4-test", "input": "hi"},
        )
        assert r_not_emb.status_code == 400
        assert r_not_emb.json()["error"]["code"] == "model_not_embedding"

        # Embedding model passed to /v1/chat/completions -> 400 model_not_chat
        r_not_chat = tc.post(
            "/v1/chat/completions",
            json={
                "model": "embeddinggemma-2-740m",
                "messages": [{"role": "user", "content": "hi"}],
            },
        )
        assert r_not_chat.status_code == 400
        assert r_not_chat.json()["error"]["code"] == "model_not_chat"

    # Embedding load failure -> 503 model_load_failed, while chat & /health keep working
    from backend.app.engine.embedding_manager import EmbeddingEngineManager
    from backend.app.engine.manager import EngineManager
    from backend.app.factory import create_app

    def broken_emb_factory(*_args: Any) -> Any:
        raise RuntimeError("corrupt embedding weights")

    chat_mgr = EngineManager(test_settings, engine_factory=lambda *_args: fake_engine)
    emb_mgr = EmbeddingEngineManager(test_settings, engine_factory=broken_emb_factory)
    err_app = create_app(
        settings=test_settings,
        engine_manager=chat_mgr,
        embedding_manager=emb_mgr,
        start_background_load=True,
    )
    with TestClient(err_app) as tc:
        r_fail = tc.post(
            "/v1/embeddings",
            json={"model": "embeddinggemma-2-740m", "input": "hi"},
        )
        assert r_fail.status_code == 503
        assert r_fail.json()["error"]["code"] == "model_load_failed"

        # Health remains 200 because chat is ready, while embeddings block reports error
        r_health = tc.get("/health")
        assert r_health.status_code == 200
        assert r_health.json()["embeddings"]["available"] is False
        assert r_health.json()["embeddings"]["state"] == "error"

        # Chat continues working unaffected
        r_chat = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "still alive?"}],
            },
        )
        assert r_chat.status_code == 200


def test_embeddings_telemetry_and_auth_parity(
    app_with_fake_engines: tuple[Any, FakeEngine, FakeEmbeddingEngine],
    make_jwt_token: Any,
    mock_jwks: Any,
) -> None:
    import asyncio

    app, _, _ = app_with_fake_engines
    token = make_jwt_token(user_id="emb-user-1")
    with TestClient(app) as tc:
        ok = tc.post(
            "/v1/embeddings",
            headers={"Authorization": f"Bearer {token}"},
            json={"model": "embeddinggemma-2-740m", "input": "track me"},
        )
        assert ok.status_code == 200

        err = tc.post(
            "/v1/embeddings",
            json={"model": "missing-emb", "input": "fail"},
        )
        assert err.status_code == 404

        asyncio.run(app.state.analytics_store.flush())
        rows = app.state.analytics_store._conn.execute(
            "SELECT model_id, status, http_status, error_type, completion_tokens, "
            "reasoning_tokens, prompt_tokens, user_id, auth_method "
            "FROM inference_events"
        ).fetchall()
        assert len(rows) >= 2
        by_model = {row[0]: row for row in rows}
        emb_ok = by_model["embeddinggemma-2-740m"]
        assert emb_ok[1] == "success"
        assert emb_ok[4] == 0
        assert emb_ok[5] == 0
        assert emb_ok[6] >= 1
        assert emb_ok[7] == "emb-user-1"
        assert emb_ok[8] == "jwt"

        emb_err = by_model["missing-emb"]
        assert emb_err[1] == "error"
        assert emb_err[2] == 404
        assert emb_err[3] == "model_not_found"

