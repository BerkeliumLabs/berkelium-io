"""Service health and engine readiness endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from backend.app.engine.manager import EngineManager

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(request: Request) -> JSONResponse:
    """Report service and LiteRT-LM engine state."""
    manager: EngineManager = request.app.state.engine_manager
    st = manager.status
    models_count = len(manager.registry.list_models())
    status_code = 503 if st.state == "error" else 200
    return JSONResponse(
        status_code=status_code,
        content={
            "status": st.state,
            "active_model": st.active_model,
            "backend": st.backend,
            "mtp_enabled": st.mtp_enabled,
            "error": st.error,
            "models_count": models_count,
            "models_dir": str(manager.settings.litert_models_dir.resolve()),
        },
    )
