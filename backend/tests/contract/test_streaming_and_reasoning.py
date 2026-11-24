"""Contract tests for US2: SSE streaming, reasoning_content, include_usage, and errors."""

from __future__ import annotations

import json

import httpx
import pytest
from fastapi.testclient import TestClient
from openai import AsyncOpenAI


def test_non_streaming_separates_reasoning_content(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.thought_text = "Let me think step by step."
    fake.reply_text = "42"
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Answer?"}],
                "reasoning_effort": "medium",
            },
        )
        assert resp.status_code == 200
        msg = resp.json()["choices"][0]["message"]
        assert msg["reasoning_content"] == "Let me think step by step."
        assert msg["content"] == "42"
        assert fake.conversations[-1].create_kwargs["thinking_config"].thinking_token_budget == 1024


def test_streaming_sse_chunks_and_reasoning_separation(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.thought_text = "Thinking..."
    fake.reply_text = "FinalAnswer"
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Stream?"}],
                "stream": True,
                "stream_options": {"include_usage": True},
            },
        )
        assert resp.status_code == 200
        lines = [ln for ln in resp.text.splitlines() if ln.startswith("data: ")]
        assert lines[-1] == "data: [DONE]"
        events = [json.loads(ln.removeprefix("data: ")) for ln in lines[:-1]]

        assert events[0]["choices"][0]["delta"]["role"] == "assistant"
        reasoning_chunks = [
            e["choices"][0]["delta"]["reasoning_content"]
            for e in events
            if e["choices"] and "reasoning_content" in e["choices"][0]["delta"]
        ]
        content_chunks = [
            e["choices"][0]["delta"]["content"]
            for e in events
            if e["choices"] and "content" in e["choices"][0]["delta"]
        ]
        assert "".join(reasoning_chunks) == "Thinking..."
        assert "".join(content_chunks) == "FinalAnswer"
        assert events[-2]["choices"][0]["finish_reason"] == "stop"
        assert events[-1]["choices"] == []
        assert events[-1]["usage"]["total_tokens"] == 20


def test_streaming_mid_stream_error_emits_error_event(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.reply_text = ""
    fake.error_to_raise = RuntimeError("Prompt exceeds max_num_tokens")
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Overflow"}],
                "stream": True,
            },
        )
        assert resp.status_code == 200
        lines = [ln for ln in resp.text.splitlines() if ln.startswith("data: ")]
        assert lines[-1] == "data: [DONE]"
        err_event = json.loads(lines[-2].removeprefix("data: "))
        assert err_event["error"]["code"] == "context_length_exceeded"


@pytest.mark.asyncio
async def test_official_openai_sdk_streaming(
    app_with_fake_engine, make_jwt_token, mock_jwks
) -> None:
    app, fake = app_with_fake_engine
    fake.reply_text = "HelloSDK"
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
        stream = await sdk.chat.completions.create(
            model="gemma-4-test",
            messages=[{"role": "user", "content": "Hi"}],
            stream=True,
        )
        collected = []
        async for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                collected.append(chunk.choices[0].delta.content)
        assert "".join(collected) == "HelloSDK"
