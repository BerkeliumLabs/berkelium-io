"""Unit tests for core logging, OpenAI error envelopes, and bounded runner."""

from __future__ import annotations

import asyncio
import json
import logging

import pytest

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError, map_engine_error
from backend.app.core.logging import configure_logging, request_id_var
from backend.app.engine.runner import EngineRunner


def test_json_logging_includes_request_id(tmp_path, capsys) -> None:
    log_file = tmp_path / "logs" / "app.log"
    cfg = Settings(log_level="INFO", log_format="json", log_file=log_file)
    configure_logging(cfg)

    token = request_id_var.set("req_test123")
    try:
        logging.getLogger("berkelium.test").info("hello structured log")
    finally:
        request_id_var.reset(token)

    captured = capsys.readouterr().out.strip().splitlines()[-1]
    record = json.loads(captured)
    assert record["request_id"] == "req_test123"
    assert record["message"] == "hello structured log"
    assert log_file.is_file()


def test_map_engine_error_variants() -> None:
    ctx_err = map_engine_error(RuntimeError("Prompt exceeds max_num_tokens"))
    assert ctx_err.status_code == 400
    assert ctx_err.code == "context_length_exceeded"

    oom_err = map_engine_error(RuntimeError("CUDA out of memory"))
    assert oom_err.status_code == 503
    assert oom_err.code == "engine_oom"

    gen_err = map_engine_error(RuntimeError("unexpected failure"))
    assert gen_err.status_code == 500
    assert gen_err.code == "engine_error"


@pytest.mark.asyncio
async def test_runner_rejects_when_queue_full() -> None:
    runner = EngineRunner(max_concurrency=1, max_queue=0, timeout=5.0)
    entered = asyncio.Event()
    release = asyncio.Event()

    async def hold_slot() -> None:
        async with runner.acquire_slot():
            entered.set()
            await release.wait()

    task = asyncio.create_task(hold_slot())
    await entered.wait()

    with pytest.raises(OpenAIError) as exc_info:
        async with runner.acquire_slot():
            pass

    assert exc_info.value.status_code == 429
    assert exc_info.value.code == "rate_limit_exceeded"
    release.set()
    await task
