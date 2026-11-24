"""Platform-guarded model management endpoints (BetterAuth protected)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from backend.app.core.auth import AuthenticatedUser, require_platform_admin
from backend.app.schemas.models import (
    CuratedCatalogResponse,
    DeleteModelResponse,
    DownloadedModelListResponse,
    DownloadRequest,
)
from backend.app.services.model_download import ModelManagementService

router = APIRouter(prefix="/api/platform/models", tags=["platform-models"])


@router.get("/catalog", response_model=CuratedCatalogResponse)
async def list_curated_catalog(
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> CuratedCatalogResponse:
    """List curated Gemma 4 E2B and E4B LiteRT-LM models with download status."""
    service: ModelManagementService = request.app.state.model_service
    return CuratedCatalogResponse(
        models_dir=str(service.models_dir),
        data=service.list_curated_catalog(),
    )


@router.post("/download")
async def download_model(
    payload: DownloadRequest,
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> StreamingResponse:
    """Download a curated Gemma 4 model from HuggingFace Hub and stream SSE progress."""
    service: ModelManagementService = request.app.state.model_service
    service.validate_curated_request(payload)
    target_key = service.resolve_target_key(payload)
    await service.acquire_download_slot(target_key)
    return StreamingResponse(
        service.stream_download(request, payload, slot_acquired=True),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/downloaded", response_model=DownloadedModelListResponse)
async def list_downloaded_models(
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> DownloadedModelListResponse:
    """List all models currently downloaded in ``LITERT_MODELS_DIR``."""
    service: ModelManagementService = request.app.state.model_service
    items = service.list_downloaded()
    return DownloadedModelListResponse(models_dir=str(service.models_dir), data=items)


@router.delete("/{model_id}", response_model=DeleteModelResponse)
async def delete_model(
    model_id: str,
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> DeleteModelResponse:
    """Delete a downloaded model from ``LITERT_MODELS_DIR``."""
    service: ModelManagementService = request.app.state.model_service
    return service.delete_model(model_id)
