"""OpenAI-compatible ``/v1/models`` endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from backend.app.core.errors import OpenAIError
from backend.app.engine.manager import EngineManager
from backend.app.engine.registry import ModelDescriptor
from backend.app.schemas.models import (
    DeleteModelResponse,
    DownloadedModelListResponse,
    DownloadRequest,
    ModelCapabilitiesSchema,
    ModelListResponse,
    ModelObject,
)
from backend.app.services.model_download import ModelManagementService

router = APIRouter(prefix="/v1", tags=["models"])


def _to_model_object(desc: ModelDescriptor, active_id: str | None) -> ModelObject:
    return ModelObject(
        id=desc.id,
        created=desc.created,
        loaded=(desc.id == active_id),
        capabilities=ModelCapabilitiesSchema(
            text=desc.capabilities.text,
            vision=desc.capabilities.vision,
            audio=desc.capabilities.audio,
            video=desc.capabilities.video,
            reasoning=desc.capabilities.reasoning,
            tools=desc.capabilities.tools,
        ),
    )


@router.get("/models", response_model=ModelListResponse)
async def list_models(request: Request) -> ModelListResponse:
    """List all ``.litertlm`` models discovered in ``LITERT_MODELS_DIR``."""
    manager: EngineManager = request.app.state.engine_manager
    active_id = manager.status.active_model if manager.status.state == "ready" else None
    items = [_to_model_object(m, active_id) for m in manager.registry.list_models()]
    return ModelListResponse(data=items)


@router.post("/models/download")
async def download_model(payload: DownloadRequest, request: Request) -> StreamingResponse:
    """Download a model from HuggingFace Hub and stream SSE progress updates."""
    service: ModelManagementService = request.app.state.model_service
    target_key = service.resolve_target_key(payload)
    await service.acquire_download_slot(target_key)
    return StreamingResponse(
        service.stream_download(request, payload, slot_acquired=True),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/models/downloaded", response_model=DownloadedModelListResponse)
async def list_downloaded_models(request: Request) -> DownloadedModelListResponse:
    """List all models currently downloaded in ``LITERT_MODELS_DIR``."""
    service: ModelManagementService = request.app.state.model_service
    items = service.list_downloaded()
    return DownloadedModelListResponse(models_dir=str(service.models_dir), data=items)


@router.get("/models/{model_id}", response_model=ModelObject)
async def get_model(model_id: str, request: Request) -> ModelObject:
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
    active_id = manager.status.active_model if manager.status.state == "ready" else None
    return _to_model_object(desc, active_id)


@router.delete("/models/{model_id}", response_model=DeleteModelResponse)
async def delete_model(model_id: str, request: Request) -> DeleteModelResponse:
    """Delete a downloaded model from ``LITERT_MODELS_DIR``."""
    service: ModelManagementService = request.app.state.model_service
    return service.delete_model(model_id)
