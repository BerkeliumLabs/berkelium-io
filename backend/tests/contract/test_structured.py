"""Unit & contract tests for US4: structured outputs (json_object, json_schema)."""

from __future__ import annotations

import json

import litert_lm
from fastapi.testclient import TestClient


def test_json_schema_valid_and_repair_retry(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    # First reply is invalid JSON; second (repair) reply is valid against schema.
    fake.reply_queue = [
        litert_lm.Message(role=litert_lm.Role.MODEL, contents=litert_lm.Contents.of("not json")),
        litert_lm.Message(
            role=litert_lm.Role.MODEL,
            contents=litert_lm.Contents.of('{"city": "Berlin", "temp_c": 18}'),
        ),
    ]

    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Weather JSON"}],
                "response_format": {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "weather",
                        "strict": True,
                        "schema": {
                            "type": "object",
                            "properties": {
                                "city": {"type": "string"},
                                "temp_c": {"type": "number"},
                            },
                            "required": ["city", "temp_c"],
                            "additionalProperties": False,
                        },
                    },
                },
            },
        )
        assert resp.status_code == 200
        parsed = json.loads(resp.json()["choices"][0]["message"]["content"])
        assert parsed == {"city": "Berlin", "temp_c": 18}


def test_invalid_response_format_schema_returns_400(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={
            "model": "gemma-4-test",
            "messages": [{"role": "user", "content": "Hi"}],
            "response_format": {
                "type": "json_schema",
                "json_schema": {"name": "bad", "schema": {"type": "not-a-json-type"}},
            },
        },
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["param"] == "response_format"


def test_max_tokens_truncation_returns_length_without_repair(app_with_fake_engine) -> None:
    app, fake = app_with_fake_engine
    fake.reply_text = '{"city": "Ber'
    fake.benchmark_info.last_decode_token_count = 5

    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-test",
                "messages": [{"role": "user", "content": "Weather"}],
                "max_tokens": 5,
                "response_format": {"type": "json_object"},
            },
        )
        assert resp.status_code == 200
        assert resp.json()["choices"][0]["finish_reason"] == "length"
