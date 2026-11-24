"""OpenAI-compatible ``POST /v1/chat/completions`` endpoint."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse

from backend.app.core.auth import AuthenticatedUser, get_optional_current_user
from backend.app.core.errors import OpenAIError
from backend.app.engine.manager import EngineManager
from backend.app.engine.runner import EngineRunner
from backend.app.schemas.analytics import InferenceEventRecord
from backend.app.schemas.chat import ChatCompletionRequest, ChatCompletionResponse
from backend.app.services.chat_service import (
    build_litert_history,
    build_sampler_config,
    build_thinking_config,
    run_non_streaming_sync,
)
from backend.app.services.streaming import StreamTelemetry, stream_chat_completion
from backend.app.services.structured import prepare_structured_output
from backend.app.services.telemetry import caller_fields, enqueue_telemetry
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
    start_perf = time.perf_counter()
    event_id = f"evt_{uuid.uuid4().hex}"
    user_id, tenant_id, api_key_id, auth_method = caller_fields(_user)
    resolved_model_id = body.model

    try:
        manager: EngineManager = request.app.state.engine_manager
        runner: EngineRunner = request.app.state.engine_runner
        settings = request.app.state.settings

        tool_adapters, tool_hint = prepare_tools(body.tools, body.tool_choice)
        structured_plan = prepare_structured_output(body.response_format)

        requested_desc = manager.registry.get(body.model)
        if requested_desc is not None and requested_desc.kind != "chat":
            raise OpenAIError(
                f"The model '{body.model}' is an embedding model and cannot be used for chat completions.",
                status_code=400,
                error_type="invalid_request_error",
                param="model",
                code="model_not_chat",
            )

        manager.require_ready_or_load(body.model)
        engine, descriptor, status = await manager.ensure_model(body.model)
        resolved_model_id = descriptor.id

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

            def _record_stream_telemetry(telemetry: StreamTelemetry) -> None:
                enqueue_telemetry(
                    request,
                    InferenceEventRecord(
                        event_id=event_id,
                        timestamp=datetime.now(timezone.utc),
                        model_id=resolved_model_id,
                        status=telemetry.status,
                        http_status=telemetry.http_status,
                        error_type=telemetry.error_type,
                        stream=True,
                        prompt_tokens=telemetry.prompt_tokens,
                        completion_tokens=telemetry.completion_tokens,
                        reasoning_tokens=telemetry.reasoning_tokens,
                        total_tokens=telemetry.total_tokens,
                        latency_ms=telemetry.latency_ms,
                        ttft_ms=telemetry.ttft_ms,
                        tokens_per_sec=telemetry.tokens_per_sec,
                        user_id=user_id,
                        tenant_id=tenant_id,
                        api_key_id=api_key_id,
                        auth_method=auth_method,
                    ),
                )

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
                        on_complete=_record_stream_telemetry,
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
            response = await asyncio.to_thread(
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

        elapsed_sec = max(time.perf_counter() - start_perf, 1e-6)
        usage = response.usage
        reasoning_tokens = (
            usage.completion_tokens_details.reasoning_tokens
            if usage.completion_tokens_details
            else 0
        )
        tps = (usage.completion_tokens / elapsed_sec) if usage.completion_tokens > 0 else 0.0
        enqueue_telemetry(
            request,
            InferenceEventRecord(
                event_id=event_id,
                timestamp=datetime.now(timezone.utc),
                model_id=resolved_model_id,
                status="success",
                http_status=200,
                error_type=None,
                stream=False,
                prompt_tokens=usage.prompt_tokens,
                completion_tokens=usage.completion_tokens,
                reasoning_tokens=reasoning_tokens,
                total_tokens=usage.total_tokens,
                latency_ms=elapsed_sec * 1000.0,
                ttft_ms=None,
                tokens_per_sec=tps,
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        return response
    except OpenAIError as exc:
        enqueue_telemetry(
            request,
            InferenceEventRecord(
                event_id=event_id,
                timestamp=datetime.now(timezone.utc),
                model_id=resolved_model_id,
                status="error",
                http_status=exc.status_code,
                error_type=exc.code or exc.error_type,
                stream=body.stream,
                latency_ms=max(0.0, (time.perf_counter() - start_perf) * 1000.0),
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        raise
    except HTTPException as exc:
        enqueue_telemetry(
            request,
            InferenceEventRecord(
                event_id=event_id,
                timestamp=datetime.now(timezone.utc),
                model_id=resolved_model_id,
                status="error",
                http_status=exc.status_code,
                error_type="http_exception",
                stream=body.stream,
                latency_ms=max(0.0, (time.perf_counter() - start_perf) * 1000.0),
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        raise
    except Exception as exc:
        enqueue_telemetry(
            request,
            InferenceEventRecord(
                event_id=event_id,
                timestamp=datetime.now(timezone.utc),
                model_id=resolved_model_id,
                status="error",
                http_status=500,
                error_type=type(exc).__name__,
                stream=body.stream,
                latency_ms=max(0.0, (time.perf_counter() - start_perf) * 1000.0),
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        raise
