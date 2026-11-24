"""FastAPI application factory, lifespan management, and request correlation middleware."""

from __future__ import annotations

import logging
import shutil
import tempfile
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.analytics import router as analytics_router
from backend.app.api.chat import router as chat_router
from backend.app.api.embeddings import router as embeddings_router
from backend.app.api.health import router as health_router
from backend.app.api.models import router as models_router
from backend.app.api.platform_models import router as platform_models_router
from backend.app.api.platform_settings import router as platform_settings_router
from backend.app.config import Settings, get_settings
from backend.app.core.auth import ApiKeyVerifier, JWKSVerifier
from backend.app.core.errors import register_exception_handlers
from backend.app.core.logging import configure_logging, log_startup_banner, request_id_var
from backend.app.core.security_checks import run_security_checks
from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.manager import EngineManager
from backend.app.engine.runner import EngineRunner
from backend.app.services.analytics_store import AnalyticsStore
from backend.app.services.model_download import ModelManagementService
from backend.app.services.runtime_settings import RuntimeSettingsService

logger = logging.getLogger("berkelium.app")


def _sweep_stale_media_dirs() -> None:
    """Remove leftover ``berkelium-media-*`` temp directories from previous crashes."""
    tmp_root = Path(tempfile.gettempdir())
    for entry in tmp_root.glob("berkelium-media-*"):
        if entry.is_dir():
            try:
                shutil.rmtree(entry, ignore_errors=True)
            except Exception as exc:
                logger.debug("Could not remove stale temp dir %s: %s", entry, exc)


def create_app(
    settings: Settings | None = None,
    engine_manager: EngineManager | None = None,
    embedding_manager: EmbeddingEngineManager | None = None,
    *,
    start_background_load: bool = True,
) -> FastAPI:
    """Build and configure the FastAPI application."""
    cfg = settings or get_settings()
    configure_logging(cfg)
    run_security_checks(cfg)
    manager = engine_manager or EngineManager(cfg)
    emb_manager = embedding_manager or EmbeddingEngineManager(cfg)
    runner = EngineRunner(
        max_concurrency=cfg.max_concurrency,
        max_queue=cfg.max_queue,
        timeout=cfg.request_timeout_seconds,
    )
    analytics_store = AnalyticsStore(
        db_path=cfg.analytics_db_path,
        retention_days=cfg.analytics_retention_days,
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        log_startup_banner(cfg)
        _sweep_stale_media_dirs()
        await analytics_store.start()
        if start_background_load:
            manager.start_background_load()
        yield
        await manager.close()
        await emb_manager.close()
        await analytics_store.close()

    app = FastAPI(
        title="Berkelium OpenAI-Compatible Inference API",
        version=cfg.app_version,
        lifespan=lifespan,
    )
    runtime_settings = RuntimeSettingsService(cfg.runtime_settings_path)
    app.state.settings = cfg
    app.state.engine_manager = manager
    app.state.embedding_manager = emb_manager
    app.state.engine_runner = runner
    app.state.analytics_store = analytics_store
    app.state.runtime_settings = runtime_settings
    app.state.model_service = ModelManagementService(
        cfg,
        manager,
        runtime_settings=runtime_settings,
        embedding_manager=emb_manager,
    )
    app.state.jwks_verifier = JWKSVerifier(cfg)
    app.state.api_key_verifier = ApiKeyVerifier(cfg)

    @app.middleware("http")
    async def request_id_middleware(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        req_id = request.headers.get("X-Request-ID") or f"req_{uuid.uuid4().hex[:12]}"
        token = request_id_var.set(req_id)
        try:
            response = await call_next(request)
            response.headers["X-Request-ID"] = req_id
            return response
        finally:
            request_id_var.reset(token)

    if cfg.cors_allow_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=cfg.cors_allow_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
        )

    register_exception_handlers(app)
    app.include_router(health_router)
    app.include_router(models_router)
    app.include_router(platform_models_router)
    app.include_router(platform_settings_router)
    app.include_router(chat_router)
    app.include_router(embeddings_router)
    app.include_router(analytics_router)
    return app
