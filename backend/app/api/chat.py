"""OpenAI-compatible ``POST /v1/chat/completions`` endpoint."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from backend.app.core.auth import AuthenticatedUser, get_optional_current_user
from backend.app.engine.manager import EngineManager
from backend.app.engine.runner import EngineRunner
from backend.app.schemas.chat import ChatCompletionRequest, ChatCompletionResponse
from backend.app.services.chat_service import (
    build_litert_history,
    build_sampler_config,
    build_thinking_config,
    run_non_streaming_sync,
)
from backend.app.services.streaming import stream_chat_completion
from backend.app.services.structured import prepare_structured_output
from backend.app.services.tools import prepare_tools

logger = logging.getLogger("berkelium.api.chat")
router = APIRouter(prefix="/v1", tags=["chat"])


def _warn_ignored_extra_params(body: ChatCompletionRequest) -> None:
    extras = body.model_extra or {}
    if extras:
        logger.warning(
            "Ignoring unsupported optional OpenAI parameters: %s",
            ", ".join(sorted(extras.keys())),
        )


@router.post("/chat/completions", response_model=None)
async def create_chat_completion(
    body: ChatCompletionRequest,
    request: Request,
    _user: AuthenticatedUser | None = Depends(get_optional_current_user),  # noqa: B008
) -> ChatCompletionResponse | StreamingResponse:
    """Create a chat completion (streaming or non-streaming) on LiteRT-LM."""
    _warn_ignored_extra_params(body)

    manager: EngineManager = request.app.state.engine_manager
    runner: EngineRunner = request.app.state.engine_runner
    settings = request.app.state.settings

    tool_adapters, tool_hint = prepare_tools(body.tools, body.tool_choice)
    structured_plan = prepare_structured_output(body.response_format)

    manager.require_ready_or_load(body.model)
    engine, descriptor, status = await manager.ensure_model(body.model)

    history, last_message = await build_litert_history(
        body.messages,
        descriptor.capabilities,
        settings,
        system_hint=tool_hint,
    )
    sampler_config = build_sampler_config(body.temperature, body.top_p, body.top_k, body.seed)
    thinking_config = build_thinking_config(body.reasoning_effort)
    max_output_tokens = body.effective_max_tokens()
    fingerprint = f"fp_{status.backend or 'cpu'}_{'mtp' if status.mtp_enabled else 'std'}"

    if body.stream:
        include_usage = bool(body.stream_options and body.stream_options.include_usage)

        async def _guarded_stream() -> Any:
            async with runner.acquire_slot():
                async for event in stream_chat_completion(
                    request,
                    engine,
                    model_id=descriptor.id,
                    system_fingerprint=fingerprint,
                    history=history,
                    last_message=last_message,
                    sampler_config=sampler_config,
                    thinking_config=thinking_config,
                    max_output_tokens=max_output_tokens,
                    include_usage=include_usage,
                    tools=tool_adapters,
                    constrained_config=structured_plan.constrained_config,
                    response_format=structured_plan.response_format,
                ):
                    yield event

        return StreamingResponse(
            _guarded_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    async with runner.acquire_slot():
        return await asyncio.to_thread(
            run_non_streaming_sync,
            engine,
            model_id=descriptor.id,
            system_fingerprint=fingerprint,
            history=history,
            last_message=last_message,
            sampler_config=sampler_config,
            thinking_config=thinking_config,
            max_output_tokens=max_output_tokens,
            stop=body.stop,
            tools=tool_adapters,
            constrained_config=structured_plan.constrained_config,
            response_format=structured_plan.response_format,
            json_schema=structured_plan.json_schema,
            require_json=structured_plan.require_json,
        )
