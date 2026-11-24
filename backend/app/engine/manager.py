"""EngineManager: owns LiteRT-LM Engine lifecycle, background load, and lazy swap."""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.core.logging import log_state_guidance
from backend.app.engine.hardware import (
    HardwareDecision,
    build_litert_backend,
    probe_gpu_subprocess,
    resolve_hardware_decision,
)
from backend.app.engine.registry import ModelDescriptor, ModelRegistry

logger = logging.getLogger("berkelium.engine.manager")

EngineState = Literal["starting", "loading", "ready", "no_model", "error"]


@dataclass
class EngineStatus:
    """Snapshot of the engine's current runtime state."""

    state: EngineState
    active_model: str | None = None
    backend: str | None = None
    mtp_enabled: bool = False
    error: str | None = None


EngineFactory = Callable[[Path, Literal["gpu", "cpu"], bool, Settings], Any]


def _default_engine_factory(
    model_path: Path,
    backend_name: Literal["gpu", "cpu"],
    mtp_enabled: bool,
    settings: Settings,
) -> Any:
    """Construct a real ``litert_lm.Engine`` instance."""
    import litert_lm

    settings.litert_cache_dir.mkdir(parents=True, exist_ok=True)
    kwargs: dict[str, Any] = {
        "backend": build_litert_backend(backend_name),
        "cache_dir": str(settings.litert_cache_dir),
    }
    if settings.litert_max_num_tokens is not None:
        kwargs["max_num_tokens"] = settings.litert_max_num_tokens
    if mtp_enabled:
        kwargs["enable_speculative_decoding"] = True
    return litert_lm.Engine(str(model_path), **kwargs)


class EngineManager:
    """Manages a single active LiteRT-LM Engine with non-blocking startup and lazy swaps."""

    def __init__(
        self,
        settings: Settings,
        registry: ModelRegistry | None = None,
        engine_factory: EngineFactory | None = None,
    ) -> None:
        self.settings = settings
        self.registry = registry or ModelRegistry(
            models_dir=settings.litert_models_dir,
            default_model_path=settings.litert_model_path,
        )
        self._engine_factory = engine_factory or _default_engine_factory
        self._lock = asyncio.Lock()
        self._engine: Any = None
        self._descriptor: ModelDescriptor | None = None
        self._status = EngineStatus(state="starting")
        self._startup_task: asyncio.Task[None] | None = None

    @property
    def status(self) -> EngineStatus:
        """Return current engine status snapshot."""
        return self._status

    @property
    def active_descriptor(self) -> ModelDescriptor | None:
        """Return the currently loaded model descriptor, if any."""
        return self._descriptor

    def start_background_load(self) -> None:
        """Schedule initial model load in the background so FastAPI binds immediately."""
        if self._startup_task is not None:
            return
        self._startup_task = asyncio.create_task(self._initial_load(), name="litert-initial-load")

    async def _initial_load(self) -> None:
        default_desc = self.registry.pick_default()
        if default_desc is None:
            self._status = EngineStatus(state="no_model")
            log_state_guidance("no_model", self.settings.litert_models_dir)
            return
        try:
            await self.ensure_model(default_desc.id)
        except OpenAIError as exc:
            logger.warning("Background model load did not reach ready: %s", exc.message)
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception("Unexpected error during background model load: %s", exc)

    def _load_sync(
        self, descriptor: ModelDescriptor, decision: HardwareDecision
    ) -> tuple[Any, Literal["gpu", "cpu"], bool]:
        """Synchronously instantiate the engine with GPU→CPU and MTP fallbacks."""
        backend_name = decision.backend_name
        mtp_enabled = decision.mtp_enabled

        if backend_name == "gpu" and self.settings.litert_gpu_probe == "subprocess":
            ok, probe_msg = probe_gpu_subprocess(descriptor.path, self.settings.litert_cache_dir)
            if not ok:
                logger.warning("%s; falling back to CPU backend", probe_msg)
                backend_name = "cpu"
                if self.settings.litert_mtp == "auto":
                    mtp_enabled = False

        try:
            engine = self._engine_factory(descriptor.path, backend_name, mtp_enabled, self.settings)
            return engine, backend_name, mtp_enabled
        except Exception as first_exc:
            if mtp_enabled and self.settings.litert_mtp == "auto":
                logger.warning("Engine init with MTP failed (%s); retrying without MTP", first_exc)
                mtp_enabled = False
                try:
                    engine = self._engine_factory(
                        descriptor.path, backend_name, False, self.settings
                    )
                    return engine, backend_name, False
                except Exception as second_exc:
                    first_exc = second_exc

            if backend_name == "gpu" and self.settings.litert_backend == "auto":
                logger.warning(
                    "GPU backend init failed (%s); falling back to CPU backend", first_exc
                )
                backend_name = "cpu"
                mtp_enabled = self.settings.litert_mtp == "on"
                engine = self._engine_factory(descriptor.path, "cpu", mtp_enabled, self.settings)
                return engine, "cpu", mtp_enabled

            raise first_exc

    async def ensure_model(self, model_id: str) -> tuple[Any, ModelDescriptor, EngineStatus]:
        """Ensure ``model_id`` is loaded and ready, lazily swapping if needed."""
        if self._status.state == "ready" and self._descriptor and self._descriptor.id == model_id:
            return self._engine, self._descriptor, self._status

        descriptor = self.registry.get(model_id)
        if descriptor is None:
            raise OpenAIError(
                f"The model '{model_id}' does not exist in {self.settings.litert_models_dir}.",
                status_code=404,
                error_type="invalid_request_error",
                param="model",
                code="model_not_found",
            )

        async with self._lock:
            if (
                self._status.state == "ready"
                and self._descriptor is not None
                and self._descriptor.id == model_id
            ):
                return self._engine, self._descriptor, self._status

            if self._engine is not None:
                logger.info(
                    "Unloading model '%s' before loading '%s'", self._status.active_model, model_id
                )
                await asyncio.to_thread(self._close_engine_sync)

            self._status = EngineStatus(state="loading", active_model=model_id)
            log_state_guidance("loading", self.settings.litert_models_dir, model_id=model_id)
            decision = resolve_hardware_decision(self.settings)

            try:
                engine, active_backend, active_mtp = await asyncio.to_thread(
                    self._load_sync, descriptor, decision
                )
            except Exception as exc:
                self._engine = None
                self._descriptor = None
                self._status = EngineStatus(
                    state="error",
                    active_model=model_id,
                    error=str(exc),
                )
                log_state_guidance(
                    "error",
                    self.settings.litert_models_dir,
                    model_id=model_id,
                    error=str(exc),
                )
                raise OpenAIError(
                    f"Failed to load model '{model_id}': {exc}",
                    status_code=503,
                    error_type="server_error",
                    code="model_load_failed",
                ) from exc

            self._engine = engine
            self._descriptor = descriptor
            self._status = EngineStatus(
                state="ready",
                active_model=descriptor.id,
                backend=active_backend,
                mtp_enabled=active_mtp,
            )
            log_state_guidance("ready", self.settings.litert_models_dir, model_id=descriptor.id)
            return self._engine, descriptor, self._status

    def require_ready_or_load(self, model_id: str) -> None:
        """Reject immediately with 503 if initial background load is still in progress."""
        if self._status.state == "loading" and self._status.active_model == model_id:
            raise OpenAIError(
                f"Model '{model_id}' is currently loading. Please retry shortly.",
                status_code=503,
                error_type="server_error",
                code="model_loading",
                headers={"Retry-After": "2"},
            )

    def _close_engine_sync(self) -> None:
        if self._engine is not None:
            try:
                if hasattr(self._engine, "close"):
                    self._engine.close()
            except Exception as exc:
                logger.warning("Error closing LiteRT-LM engine: %s", exc)
            finally:
                self._engine = None
                self._descriptor = None

    async def close(self) -> None:
        """Cancel startup load if running and release engine resources."""
        if self._startup_task is not None and not self._startup_task.done():
            self._startup_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._startup_task
        async with self._lock:
            await asyncio.to_thread(self._close_engine_sync)
            logger.info("EngineManager closed cleanly")
