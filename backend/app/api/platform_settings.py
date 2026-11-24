"""Admin-only global runtime settings endpoints (HF_TOKEN management)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from backend.app.core.auth import AuthenticatedUser, require_platform_admin
from backend.app.schemas.models import (
    RuntimeSettingsResponse,
    RuntimeSettingsUpdateRequest,
)
from backend.app.services.runtime_settings import RuntimeSettingsService

router = APIRouter(prefix="/api/platform/settings", tags=["platform-settings"])


@router.get("", response_model=RuntimeSettingsResponse)
async def get_platform_settings(
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> RuntimeSettingsResponse:
    """Return masked global runtime settings status."""
    service: RuntimeSettingsService = request.app.state.runtime_settings
    return service.get_status()


@router.put("", response_model=RuntimeSettingsResponse)
async def update_platform_settings(
    payload: RuntimeSettingsUpdateRequest,
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> RuntimeSettingsResponse:
    """Set or clear the global ``HF_TOKEN``."""
    service: RuntimeSettingsService = request.app.state.runtime_settings
    return service.set_hf_token(payload.hf_token)


@router.delete("", response_model=RuntimeSettingsResponse)
async def clear_platform_settings(
    request: Request,
    _user: AuthenticatedUser = Depends(require_platform_admin),  # noqa: B008
) -> RuntimeSettingsResponse:
    """Clear the persisted global ``HF_TOKEN``."""
    service: RuntimeSettingsService = request.app.state.runtime_settings
    return service.clear_hf_token()
