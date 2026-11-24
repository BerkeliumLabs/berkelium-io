"""OpenAI-compatible ``/v1/models`` endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from backend.app.core.auth import AuthenticatedUser, get_optional_current_user
from backend.app.core.errors import OpenAIError
from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.manager import EngineManager
from backend.app.engine.registry import ModelDescriptor
from backend.app.schemas.models import (
    ModelCapabilitiesSchema,
    ModelListResponse,
    ModelObject,
)

router = APIRouter(prefix="/v1", tags=["models"])


def _to_model_object(
    desc: ModelDescriptor,
    active_chat_id: str | None,
    active_embedding_id: str | None = None,
) -> ModelObject:
    is_loaded = (
        desc.id == active_embedding_id
        if desc.kind == "embedding"
        else desc.id == active_chat_id
    )
    return ModelObject(
        id=desc.id,
        created=desc.created,
        kind=desc.kind,
        loaded=is_loaded,
        capabilities=ModelCapabilitiesSchema(
            text=desc.capabilities.text,
            vision=desc.capabilities.vision,
            audio=desc.capabilities.audio,
            video=desc.capabilities.video,
            reasoning=desc.capabilities.reasoning,
            tools=desc.capabilities.tools,
            embeddings=desc.capabilities.embeddings,
        ),
    )


def _active_model_ids(request: Request) -> tuple[str | None, str | None]:
    manager: EngineManager = request.app.state.engine_manager
    active_chat_id = manager.status.active_model if manager.status.state == "ready" else None
    emb_manager: EmbeddingEngineManager | None = getattr(
        request.app.state, "embedding_manager", None
    )
    active_emb_id = (
        emb_manager.status.active_model
        if emb_manager is not None and emb_manager.status.state == "ready"
        else None
    )
    return active_chat_id, active_emb_id


@router.get("/models", response_model=ModelListResponse)
async def list_models(
    request: Request,
    _user: AuthenticatedUser | None = Depends(get_optional_current_user),  # noqa: B008
) -> ModelListResponse:
    """List all ``.litertlm`` models discovered in ``LITERT_MODELS_DIR``."""
    manager: EngineManager = request.app.state.engine_manager
    active_chat_id, active_emb_id = _active_model_ids(request)
    items = [
        _to_model_object(m, active_chat_id, active_emb_id)
        for m in manager.registry.list_models()
    ]
    return ModelListResponse(data=items)


@router.get("/models/{model_id}", response_model=ModelObject)
async def get_model(
    model_id: str,
    request: Request,
    _user: AuthenticatedUser | None = Depends(get_optional_current_user),  # noqa: B008
) -> ModelObject:
    """Retrieve metadata for a single local ``.litertlm`` model."""
    manager: EngineManager = request.app.state.engine_manager
    desc = manager.registry.get(model_id)
    if desc is None:
        raise OpenAIError(
            f"The model '{model_id}' does not exist.",
            status_code=404,
            error_type="invalid_request_error",
            param="model",
            code="model_not_found",
        )
    active_chat_id, active_emb_id = _active_model_ids(request)
    return _to_model_object(desc, active_chat_id, active_emb_id)
