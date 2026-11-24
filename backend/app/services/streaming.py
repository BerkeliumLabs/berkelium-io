"""Async SSE streaming bridge for LiteRT-LM ``send_message_async``."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass
from typing import Any, Literal

import litert_lm
from fastapi import Request

from backend.app.core.errors import map_engine_error
from backend.app.core.logging import request_id_var
from backend.app.schemas.chat import (
    ChatCompletionChunk,
    ChunkChoice,
    ChunkDelta,
    Usage,
)
from backend.app.services.chat_service import (
    build_tool_calls_response,
    compute_usage,
    extract_litert_text,
    extract_litert_thought,
)

logger = logging.getLogger("berkelium.services.streaming")


@dataclass(frozen=True)
class _ChunkEvent:
    thought: str | None
    text: str
    tool_calls: list[Any]


@dataclass(frozen=True)
class _DoneEvent:
    finish_reason: Literal["stop", "length", "tool_calls", "content_filter"]
    usage: Usage


@dataclass(frozen=True)
class _ErrorEvent:
    exc: Exception


@dataclass(frozen=True)
class StreamTelemetry:
    """Telemetry captured during a streaming chat completion."""

    status: Literal["success", "error"]
    http_status: int
    error_type: str | None
    prompt_tokens: int
    completion_tokens: int
    reasoning_tokens: int
    total_tokens: int
    latency_ms: float
    ttft_ms: float | None
    tokens_per_sec: float


_StreamItem = _ChunkEvent | _DoneEvent | _ErrorEvent | None


def _sse_line(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


async def stream_chat_completion(
    request: Request,
    engine: Any,
    *,
    model_id: str,
    system_fingerprint: str,
    history: list[litert_lm.Message],
    last_message: litert_lm.Message,
    sampler_config: litert_lm.SamplerConfig | None,
    thinking_config: litert_lm.ThinkingConfig | None,
    max_output_tokens: int | None,
    include_usage: bool,
    tools: list[Any] | None = None,
    constrained_config: litert_lm.ConstrainedDecodingConfig | None = None,
    response_format: litert_lm.ResponseFormat | None = None,
    on_complete: Callable[[StreamTelemetry], None] | None = None,
) -> AsyncIterator[str]:
    """Stream ``chat.completion.chunk`` SSE events with disconnect cancellation."""
    completion_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
    created = int(time.time())
    start_perf = time.perf_counter()
    first_token_perf: float | None = None
    final_usage: Usage | None = None
    stream_status: Literal["success", "error"] = "error"
    http_status = 499
    error_type: str | None = "client_disconnected"
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue[_StreamItem] = asyncio.Queue()
    cancel_event = threading.Event()
    req_id = request_id_var.get()

    conv_kwargs: dict[str, Any] = {}
    if history:
        conv_kwargs["messages"] = history
    if sampler_config is not None:
        conv_kwargs["sampler_config"] = sampler_config
    if thinking_config is not None:
        conv_kwargs["thinking_config"] = thinking_config
    if max_output_tokens is not None:
        conv_kwargs["max_output_tokens"] = max_output_tokens
    if tools:
        conv_kwargs["tools"] = tools
        conv_kwargs["automatic_tool_calling"] = False
    if constrained_config is not None:
        conv_kwargs["constrained_decoding_config"] = constrained_config

    send_kwargs: dict[str, Any] = {}
    if thinking_config is not None:
        send_kwargs["thinking_config"] = thinking_config
    if max_output_tokens is not None:
        send_kwargs["max_output_tokens"] = max_output_tokens
    if response_format is not None:
        send_kwargs["response_format"] = response_format

    def worker() -> None:
        token = request_id_var.set(req_id)
        acc_text: list[str] = []
        acc_thought: list[str] = []
        saw_tool_calls = False
        try:
            with engine.create_conversation(**conv_kwargs) as conversation:
                for chunk in conversation.send_message_async(last_message, **send_kwargs):
                    if cancel_event.is_set():
                        if hasattr(conversation, "cancel_process"):
                            conversation.cancel_process()
                        break
                    thought = extract_litert_thought(chunk)
                    text = extract_litert_text(chunk)
                    raw_tcs = list(getattr(chunk, "tool_calls", None) or [])
                    if thought:
                        acc_thought.append(thought)
                    if text:
                        acc_text.append(text)
                    if raw_tcs:
                        saw_tool_calls = True
                    loop.call_soon_threadsafe(
                        queue.put_nowait, _ChunkEvent(thought=thought, text=text, tool_calls=raw_tcs)
                    )

                if not cancel_event.is_set():
                    usage = compute_usage(
                        conversation,
                        extract_litert_text(last_message),
                        "".join(acc_text),
                        "".join(acc_thought) or None,
                    )
                    finish: Literal["stop", "length", "tool_calls", "content_filter"] = (
                        "tool_calls" if saw_tool_calls else "stop"
                    )
                    loop.call_soon_threadsafe(
                        queue.put_nowait, _DoneEvent(finish_reason=finish, usage=usage)
                    )
        except Exception as exc:
            loop.call_soon_threadsafe(queue.put_nowait, _ErrorEvent(exc=exc))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, None)
            request_id_var.reset(token)

    thread = threading.Thread(target=worker, daemon=True, name=f"litert-stream-{req_id}")
    thread.start()

    try:
        initial = ChatCompletionChunk(
            id=completion_id,
            created=created,
            model=model_id,
            system_fingerprint=system_fingerprint,
            choices=[ChunkChoice(index=0, delta=ChunkDelta(role="assistant", content=""))],
        )
        yield _sse_line(initial.model_dump(exclude_none=True))

        while True:
            if await request.is_disconnected():
                logger.info("client_disconnected mid-stream; cancelling inference")
                cancel_event.set()
                break

            try:
                item = await asyncio.wait_for(queue.get(), timeout=0.25)
            except asyncio.TimeoutError:
                continue

            if item is None:
                break

            if isinstance(item, _ChunkEvent):
                if first_token_perf is None and (item.thought or item.text or item.tool_calls):
                    first_token_perf = time.perf_counter()
                if item.thought:
                    c = ChatCompletionChunk(
                        id=completion_id,
                        created=created,
                        model=model_id,
                        system_fingerprint=system_fingerprint,
                        choices=[
                            ChunkChoice(index=0, delta=ChunkDelta(reasoning_content=item.thought))
                        ],
                    )
                    yield _sse_line(c.model_dump(exclude_none=True))
                if item.text:
                    c = ChatCompletionChunk(
                        id=completion_id,
                        created=created,
                        model=model_id,
                        system_fingerprint=system_fingerprint,
                        choices=[ChunkChoice(index=0, delta=ChunkDelta(content=item.text))],
                    )
                    yield _sse_line(c.model_dump(exclude_none=True))
                if item.tool_calls:
                    tc_responses = build_tool_calls_response(item.tool_calls)
                    delta_tcs = [
                        {
                            "index": idx,
                            "id": tc.id,
                            "type": "function",
                            "function": {
                                "name": tc.function.name,
                                "arguments": tc.function.arguments,
                            },
                        }
                        for idx, tc in enumerate(tc_responses)
                    ]
                    c = ChatCompletionChunk(
                        id=completion_id,
                        created=created,
                        model=model_id,
                        system_fingerprint=system_fingerprint,
                        choices=[ChunkChoice(index=0, delta=ChunkDelta(tool_calls=delta_tcs))],
                    )
                    yield _sse_line(c.model_dump(exclude_none=True))
            elif isinstance(item, _DoneEvent):
                final_usage = item.usage
                stream_status = "success"
                http_status = 200
                error_type = None
                final_choice = ChatCompletionChunk(
                    id=completion_id,
                    created=created,
                    model=model_id,
                    system_fingerprint=system_fingerprint,
                    choices=[
                        ChunkChoice(index=0, delta=ChunkDelta(), finish_reason=item.finish_reason)
                    ],
                )
                yield _sse_line(final_choice.model_dump(exclude_none=True))
                if include_usage:
                    usage_chunk = ChatCompletionChunk(
                        id=completion_id,
                        created=created,
                        model=model_id,
                        system_fingerprint=system_fingerprint,
                        choices=[],
                        usage=item.usage,
                    )
                    yield _sse_line(usage_chunk.model_dump(exclude_none=True))
                yield "data: [DONE]\n\n"
            elif isinstance(item, _ErrorEvent):
                err = map_engine_error(item.exc)
                stream_status = "error"
                http_status = err.status_code
                error_type = err.code
                logger.error("Mid-stream error (%s): %s", err.code, err.message)
                yield _sse_line(err.to_dict())
                yield "data: [DONE]\n\n"
                break
    finally:
        cancel_event.set()
        await asyncio.to_thread(thread.join, 2.0)
        if on_complete is not None:
            end_perf = time.perf_counter()
            latency_ms = max(0.0, (end_perf - start_perf) * 1000.0)
            ttft_ms = (
                max(0.0, (first_token_perf - start_perf) * 1000.0)
                if first_token_perf is not None
                else None
            )
            prompt_tokens = final_usage.prompt_tokens if final_usage else 0
            completion_tokens = final_usage.completion_tokens if final_usage else 0
            reasoning_tokens = (
                final_usage.completion_tokens_details.reasoning_tokens
                if final_usage and final_usage.completion_tokens_details
                else 0
            )
            total_tokens = final_usage.total_tokens if final_usage else 0
            elapsed_sec = max(end_perf - start_perf, 1e-6)
            tps = (completion_tokens / elapsed_sec) if completion_tokens > 0 else 0.0
            try:
                on_complete(
                    StreamTelemetry(
                        status=stream_status,
                        http_status=http_status,
                        error_type=error_type,
                        prompt_tokens=prompt_tokens,
                        completion_tokens=completion_tokens,
                        reasoning_tokens=reasoning_tokens,
                        total_tokens=total_tokens,
                        latency_ms=latency_ms,
                        ttft_ms=ttft_ms,
                        tokens_per_sec=tps,
                    )
                )
            except Exception as exc:
                logger.warning("Failed to emit stream telemetry: %s", exc)
