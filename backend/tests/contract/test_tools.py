"""Unit & contract tests for US3: tool/function calling."""

from __future__ import annotations

import json

import litert_lm
from fastapi.testclient import TestClient

from backend.app.services.tools import prepare_tools

_WEATHER_TOOL = {
    "type": "function",
    "function": {
        "name": "get_weather",
        "description": "Get current weather for a city.",
        "parameters": {
            "type": "object",
            "properties": {"city": {"type": "string"}},
            "required": ["city"],
        },
    },
}


def test_prepare_tools_variants() -> None:
    adapters, hint = prepare_tools([_WEATHER_TOOL], "auto")
    assert adapters is not None and len(adapters) == 1
    assert adapters[0].get_tool_description()["name"] == "get_weather"
    assert hint is None

    none_adapters, _ = prepare_tools([_WEATHER_TOOL], "none")
    assert none_adapters is None

    forced_adapters, forced_hint = prepare_tools(
        [_WEATHER_TOOL], {"type": "function", "function": {"name": "get_weather"}}
    )
    assert forced_adapters is not None and len(forced_adapters) == 1
    assert forced_hint and "get_weather" in forced_hint


def test_tool_calling_non_streaming_and_followup(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.reply_text = ""
    fake.tool_calls = [
        litert_lm.ToolCall(name="get_weather", arguments={"city": "Tokyo"}, id="call_1")
    ]

    with TestClient(app) as tc:
        resp1 = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Weather in Tokyo?"}],
                "tools": [_WEATHER_TOOL],
            },
        )
        assert resp1.status_code == 200
        choice = resp1.json()["choices"][0]
        assert choice["finish_reason"] == "tool_calls"
        tc_out = choice["message"]["tool_calls"][0]
        assert tc_out["function"]["name"] == "get_weather"
        assert json.loads(tc_out["function"]["arguments"]) == {"city": "Tokyo"}
        assert fake.conversations[-1].create_kwargs["automatic_tool_calling"] is False

        # Follow-up with role: tool result
        fake.tool_calls = []
        fake.reply_text = "It is 22C in Tokyo."
        resp2 = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [
                    {"role": "user", "content": "Weather in Tokyo?"},
                    choice["message"],
                    {
                        "role": "tool",
                        "tool_call_id": "call_1",
                        "name": "get_weather",
                        "content": '{"temp": 22}',
                    },
                ],
                "tools": [_WEATHER_TOOL],
            },
        )
        assert resp2.status_code == 200
        assert resp2.json()["choices"][0]["message"]["content"] == "It is 22C in Tokyo."


def test_streaming_tool_calls_delta(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.reply_text = ""
    fake.tool_calls = [
        litert_lm.ToolCall(name="get_weather", arguments={"city": "Paris"}, id="call_2")
    ]

    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Weather in Paris?"}],
                "tools": [_WEATHER_TOOL],
                "stream": True,
            },
        )
        assert resp.status_code == 200
        lines = [ln for ln in resp.text.splitlines() if ln.startswith("data: ")]
        events = [json.loads(ln.removeprefix("data: ")) for ln in lines[:-1]]
        tc_deltas = [
            e["choices"][0]["delta"]["tool_calls"]
            for e in events
            if e["choices"] and e["choices"][0]["delta"].get("tool_calls")
        ]
        assert len(tc_deltas) == 1
        assert tc_deltas[0][0]["function"]["name"] == "get_weather"
        assert events[-1]["choices"][0]["finish_reason"] == "tool_calls"


def test_malformed_tool_returns_400(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={
            "model": "gemma-4-test",
            "messages": [{"role": "user", "content": "Hi"}],
            "tools": [{"type": "function", "function": {"description": "missing name"}}],
        },
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "invalid_tool_definition"
