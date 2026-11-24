"""OpenAI-compatible ``POST /v1/embeddings`` endpoint."""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request

from backend.app.core.auth import AuthenticatedUser, get_optional_current_user
from backend.app.core.errors import OpenAIError
from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.runner import EngineRunner
from backend.app.schemas.analytics import InferenceEventRecord
from backend.app.schemas.embeddings import (
    EmbeddingRequest,
    EmbeddingResponse,
    EmbeddingUsage,
)
from backend.app.services.embedding_service import compute_embeddings
from backend.app.services.telemetry import caller_fields, enqueue_telemetry

logger = logging.getLogger("berkelium.api.embeddings")
router = APIRouter(prefix="/v1", tags=["embeddings"])


def _warn_ignored_params(body: EmbeddingRequest) -> None:
    ignored: list[str] = []
    if body.user is not None:
        ignored.append("user")
    if body.model_extra:
        ignored.extend(sorted(body.model_extra.keys()))
    if ignored:
        logger.warning(
            "Ignoring unsupported optional OpenAI embedding parameters: %s",
            ", ".join(ignored),
        )


@router.post("/embeddings", response_model=EmbeddingResponse)
async def create_embedding(
    body: EmbeddingRequest,
    request: Request,
    _user: AuthenticatedUser | None = Depends(get_optional_current_user),  # noqa: B008
) -> EmbeddingResponse:
    """Create embeddings for input text(s) using LiteRT-LM EmbeddingEngine."""
    _warn_ignored_params(body)
    start_perf = time.perf_counter()
    event_id = f"evt_{uuid.uuid4().hex}"
    user_id, tenant_id, api_key_id, auth_method = caller_fields(_user)
    resolved_model_id = body.model

    try:
        emb_manager: EmbeddingEngineManager = request.app.state.embedding_manager
        runner: EngineRunner = request.app.state.engine_runner

        engine, descriptor, _status = await emb_manager.ensure_model(body.model)
        resolved_model_id = descriptor.id
        texts = body.normalized_inputs()

        async with runner.acquire_slot():
            items, prompt_tokens = await asyncio.to_thread(
                compute_embeddings,
                engine,
                texts,
                encoding_format=body.encoding_format,
                dimensions=body.dimensions,
                max_context_tokens=descriptor.max_context_tokens,
            )

        elapsed_ms = max(0.0, (time.perf_counter() - start_perf) * 1000.0)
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
                prompt_tokens=prompt_tokens,
                completion_tokens=0,
                reasoning_tokens=0,
                total_tokens=prompt_tokens,
                latency_ms=elapsed_ms,
                ttft_ms=None,
                tokens_per_sec=0.0,
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        return EmbeddingResponse(
            data=items,
            model=descriptor.id,
            usage=EmbeddingUsage(prompt_tokens=prompt_tokens, total_tokens=prompt_tokens),
        )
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
                stream=False,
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
                stream=False,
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
                stream=False,
                latency_ms=max(0.0, (time.perf_counter() - start_perf) * 1000.0),
                user_id=user_id,
                tenant_id=tenant_id,
                api_key_id=api_key_id,
                auth_method=auth_method,
            ),
        )
        raise
