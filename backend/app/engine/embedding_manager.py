"""EmbeddingEngineManager: owns a separate LiteRT-LM EmbeddingEngine lifecycle."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.engine.hardware import build_litert_backend, resolve_hardware_decision
from backend.app.engine.registry import ModelDescriptor, ModelRegistry

logger = logging.getLogger("berkelium.engine.embedding_manager")

EmbeddingState = Literal["not_loaded", "loading", "ready", "error", "unsupported"]


@dataclass
class EmbeddingStatus:
    """Snapshot of the embedding engine's current runtime state."""

    state: EmbeddingState = "not_loaded"
    active_model: str | None = None
    backend: str | None = None
    error: str | None = None


EmbeddingEngineFactory = Callable[[Path, Literal["gpu", "cpu"], Settings], Any]


def _default_embedding_engine_factory(
    model_path: Path,
    backend_name: Literal["gpu", "cpu"],
    settings: Settings,
) -> Any:
    """Construct a real ``litert_lm.EmbeddingEngine`` instance."""
    import litert_lm

    embedding_cls = getattr(litert_lm, "EmbeddingEngine", None)
    if embedding_cls is None:
        raise RuntimeError("Installed litert_lm package does not provide EmbeddingEngine")

    settings.litert_cache_dir.mkdir(parents=True, exist_ok=True)
    backend = build_litert_backend(backend_name)
    return embedding_cls(
        str(model_path),
        backend=backend,
        cache_dir=str(settings.litert_cache_dir),
    )


class EmbeddingEngineManager:
    """Manages a dedicated LiteRT-LM EmbeddingEngine slot alongside the chat engine."""

    def __init__(
        self,
        settings: Settings,
        registry: ModelRegistry | None = None,
        engine_factory: EmbeddingEngineFactory | None = None,
    ) -> None:
        self.settings = settings
        self.registry = registry or ModelRegistry(
            models_dir=settings.litert_models_dir,
            default_model_path=settings.litert_model_path,
        )
        self._engine_factory = engine_factory or _default_embedding_engine_factory
        self._lock = asyncio.Lock()
        self._engine: Any = None
        self._descriptor: ModelDescriptor | None = None
        self._status = EmbeddingStatus()

    @property
    def status(self) -> EmbeddingStatus:
        """Return current embedding engine status snapshot."""
        return self._status

    @property
    def active_descriptor(self) -> ModelDescriptor | None:
        """Return the currently loaded embedding model descriptor, if any."""
        return self._descriptor

    def _check_runtime_supported(self) -> None:
        if self._engine_factory is _default_embedding_engine_factory:
            import litert_lm

            if getattr(litert_lm, "EmbeddingEngine", None) is None:
                self._status = EmbeddingStatus(
                    state="unsupported",
                    error="Installed litert_lm package lacks EmbeddingEngine support.",
                )
                logger.error("EmbeddingEngine is unavailable in installed litert_lm package")
                raise OpenAIError(
                    "Embeddings are not supported by the installed LiteRT-LM runtime.",
                    status_code=501,
                    error_type="server_error",
                    code="embeddings_unsupported",
                )

    def _load_sync(
        self, descriptor: ModelDescriptor, preferred_backend: Literal["gpu", "cpu"]
    ) -> tuple[Any, Literal["gpu", "cpu"]]:
        """Synchronously instantiate the embedding engine with GPU→CPU fallback."""
        try:
            engine = self._engine_factory(descriptor.path, preferred_backend, self.settings)
            return engine, preferred_backend
        except Exception as first_exc:
            if preferred_backend == "gpu" and self.settings.litert_backend == "auto":
                logger.warning(
                    "Embedding GPU backend init failed (%s); falling back to CPU backend",
                    first_exc,
                )
                engine = self._engine_factory(descriptor.path, "cpu", self.settings)
                return engine, "cpu"
            raise first_exc

    async def ensure_model(
        self, model_id: str
    ) -> tuple[Any, ModelDescriptor, EmbeddingStatus]:
        """Ensure embedding ``model_id`` is loaded and ready, lazily loading or swapping."""
        if (
            self._status.state == "ready"
            and self._descriptor is not None
            and self._descriptor.id == model_id
        ):
            return self._engine, self._descriptor, self._status

        if self._status.state == "loading" and self._status.active_model == model_id:
            raise OpenAIError(
                f"Embedding model '{model_id}' is currently loading. Please retry shortly.",
                status_code=503,
                error_type="server_error",
                code="model_loading",
                headers={"Retry-After": "2"},
            )

        descriptor = self.registry.get(model_id)
        if descriptor is None:
            raise OpenAIError(
                f"The embedding model '{model_id}' is not installed in "
                f"{self.settings.litert_models_dir}. Download it from the curated model catalog.",
                status_code=404,
                error_type="invalid_request_error",
                param="model",
                code="model_not_found",
            )

        if descriptor.kind != "embedding":
            raise OpenAIError(
                f"The model '{model_id}' is a chat model and does not support embeddings.",
                status_code=400,
                error_type="invalid_request_error",
                param="model",
                code="model_not_embedding",
            )

        self._check_runtime_supported()

        async with self._lock:
            if (
                self._status.state == "ready"
                and self._descriptor is not None
                and self._descriptor.id == model_id
            ):
                return self._engine, self._descriptor, self._status

            if self._engine is not None:
                logger.info(
                    "Unloading embedding model '%s' before loading '%s'",
                    self._status.active_model,
                    model_id,
                )
                await asyncio.to_thread(self._close_engine_sync)

            self._status = EmbeddingStatus(state="loading", active_model=model_id)
            logger.info("Loading embedding model '%s' from %s", model_id, descriptor.path)
            decision = resolve_hardware_decision(self.settings)

            try:
                engine, active_backend = await asyncio.to_thread(
                    self._load_sync, descriptor, decision.backend_name
                )
            except Exception as exc:
                self._engine = None
                self._descriptor = None
                self._status = EmbeddingStatus(
                    state="error",
                    active_model=model_id,
                    error=str(exc),
                )
                logger.error("Failed to load embedding model '%s': %s", model_id, exc)
                raise OpenAIError(
                    f"Failed to load embedding model '{model_id}': {exc}",
                    status_code=503,
                    error_type="server_error",
                    code="model_load_failed",
                ) from exc

            self._engine = engine
            self._descriptor = descriptor
            self._status = EmbeddingStatus(
                state="ready",
                active_model=descriptor.id,
                backend=active_backend,
            )
            logger.info(
                "Embedding model '%s' ready (backend=%s)",
                descriptor.id,
                active_backend,
            )
            return self._engine, descriptor, self._status

    def _close_engine_sync(self) -> None:
        if self._engine is not None:
            try:
                if hasattr(self._engine, "close"):
                    self._engine.close()
            except Exception as exc:
                logger.warning("Error closing LiteRT-LM EmbeddingEngine: %s", exc)
            finally:
                self._engine = None
                self._descriptor = None

    async def close(self) -> None:
        """Release embedding engine resources on shutdown."""
        async with self._lock:
            await asyncio.to_thread(self._close_engine_sync)
            self._status = EmbeddingStatus()
            logger.info("EmbeddingEngineManager closed cleanly")
