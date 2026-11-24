"""Contract tests for US1: non-streaming POST /v1/chat/completions & OpenAI SDK."""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import AsyncOpenAI, NotFoundError

from backend.app.engine.manager import EngineStatus


def test_non_streaming_chat_completion_shape(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={
            "model": "gemma-4-test",
            "messages": [
                {"role": "system", "content": "Be concise."},
                {"role": "user", "content": "Say hi"},
            ],
            "temperature": 0.2,
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["id"].startswith("chatcmpl-")
    assert body["object"] == "chat.completion"
    assert body["model"] == "gemma-4-test"
    assert body["choices"][0]["message"]["role"] == "assistant"
    assert body["choices"][0]["message"]["content"] == "Hello from FakeEngine!"
    assert body["choices"][0]["finish_reason"] == "stop"
    assert body["usage"]["prompt_tokens"] == 12
    assert body["usage"]["completion_tokens"] == 8
    assert body["usage"]["total_tokens"] == 20


def test_non_streaming_returns_503_when_loading(test_settings, fake_engine) -> None:
    from backend.app.engine.manager import EngineManager
    from backend.app.factory import create_app

    manager = EngineManager(test_settings, engine_factory=lambda *_args: fake_engine)
    app = create_app(settings=test_settings, engine_manager=manager, start_background_load=False)
    with TestClient(app) as tc:
        manager._status = EngineStatus(state="loading", active_model="gemma-4-test")
        resp = tc.post(
            "/v1/chat/completions",
            json={"model": "gemma-4-test", "messages": [{"role": "user", "content": "hi"}]},
        )
        assert resp.status_code == 503
        assert resp.json()["error"]["code"] == "model_loading"


def test_non_streaming_unknown_model_returns_404(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={"model": "missing-model", "messages": [{"role": "user", "content": "hi"}]},
    )
    assert resp.status_code == 404
    assert resp.json()["error"]["code"] == "model_not_found"


def test_unsupported_n_gt_1_returns_400(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={"model": "gemma-4-test", "messages": [{"role": "user", "content": "hi"}], "n": 2},
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["type"] == "invalid_request_error"


@pytest.mark.asyncio
async def test_official_openai_sdk_non_streaming(
    app_with_fake_engine, make_jwt_token, mock_jwks
) -> None:
    app, _ = app_with_fake_engine
    await app.state.engine_manager.ensure_model("gemma-4-test")
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(
        transport=transport, base_url="http://testserver/v1"
    ) as http_client:
        sdk = AsyncOpenAI(
            api_key=make_jwt_token(),
            base_url="http://testserver/v1",
            http_client=http_client,
        )
        completion = await sdk.chat.completions.create(
            model="gemma-4-test",
            messages=[{"role": "user", "content": "Hello"}],
        )
        assert completion.choices[0].message.content == "Hello from FakeEngine!"
        assert completion.usage is not None
        assert completion.usage.total_tokens == 20

        with pytest.raises(NotFoundError):
            await sdk.chat.completions.create(
                model="nope",
                messages=[{"role": "user", "content": "Hello"}],
            )
