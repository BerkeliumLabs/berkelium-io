"""Service health and engine readiness endpoint."""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.manager import EngineManager

router = APIRouter(tags=["health"])


@router.get("/health")
async def health(request: Request) -> JSONResponse:
    """Report service, chat engine, and embedding engine state."""
    manager: EngineManager = request.app.state.engine_manager
    st = manager.status
    models_count = len(manager.registry.list_models())
    emb_manager: EmbeddingEngineManager | None = getattr(
        request.app.state, "embedding_manager", None
    )
    emb_block = (
        {
            "available": emb_manager.status.state in ("not_loaded", "ready")
            and any(m.kind == "embedding" for m in manager.registry.list_models()),
            "state": emb_manager.status.state,
            "active_model": emb_manager.status.active_model,
            "error": emb_manager.status.error,
        }
        if emb_manager is not None
        else {"available": False, "state": "not_loaded", "active_model": None, "error": None}
    )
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
            "embeddings": emb_block,
        },
    )
