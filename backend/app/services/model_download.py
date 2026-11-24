"""Model download and management service backed by HuggingFace Hub."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import shutil
import threading
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

from fastapi import Request
from huggingface_hub import hf_hub_download, snapshot_download
from tqdm import tqdm

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.manager import EngineManager
from backend.app.schemas.models import (
    CuratedModelInfo,
    DeleteModelResponse,
    DownloadedModelInfo,
    DownloadProgressEvent,
    DownloadRequest,
)
from backend.app.services.model_catalog import CURATED_MODELS, CuratedModelSpec, find_curated_model
from backend.app.services.runtime_settings import RuntimeSettingsService

logger = logging.getLogger("berkelium.services.model_download")

_IGNORED_DIR_NAMES = frozenset({".cache", ".huggingface", "__pycache__"})
_IGNORED_SUFFIXES = (".incomplete", ".lock", ".part", ".tmp")


class _DownloadCancelledError(Exception):
    """Raised inside worker thread when SSE client disconnects."""


def _sse_line(event: DownloadProgressEvent) -> str:
    """Format a ``DownloadProgressEvent`` as an SSE data frame."""
    return f"data: {json.dumps(event.model_dump(exclude_none=True))}\n\n"


def _make_tqdm_class(
    *,
    loop: asyncio.AbstractEventLoop,
    queue: asyncio.Queue[DownloadProgressEvent | None],
    repo_id: str,
    default_filename: str | None,
    cancel_event: threading.Event,
) -> type[tqdm[Any]]:
    """Build a ``tqdm`` subclass that forwards byte progress to an ``asyncio.Queue``."""

    class _SSEProgressTqdm(tqdm):  # type: ignore[type-arg]
        def __init__(self, *args: Any, **kwargs: Any) -> None:
            kwargs.setdefault("file", io.StringIO())
            kwargs["disable"] = False
            super().__init__(*args, **kwargs)

        def display(self, msg: str | None = None, pos: int | None = None) -> None:
            return None

        def update(self, n: float = 1) -> bool | None:
            if cancel_event.is_set():
                raise _DownloadCancelledError("Client disconnected during download.")
            result = super().update(n)
            total = int(self.total) if self.total and self.total > 0 else None
            downloaded = int(self.n)
            percent = round(min(100.0, (downloaded / total) * 100.0), 2) if total else None
            event = DownloadProgressEvent(
                event="progress",
                status="downloading",
                repo_id=repo_id,
                filename=str(self.desc) if self.desc else default_filename,
                downloaded_bytes=downloaded,
                total_bytes=total,
                percent=percent,
            )
            loop.call_soon_threadsafe(queue.put_nowait, event)
            return bool(result) if result is not None else None

    return _SSEProgressTqdm


class ModelManagementService:
    """Downloads, lists, and deletes local models under ``Settings.litert_models_dir``."""

    def __init__(
        self,
        settings: Settings,
        engine_manager: EngineManager,
        runtime_settings: RuntimeSettingsService | None = None,
        embedding_manager: EmbeddingEngineManager | None = None,
    ) -> None:
        self._settings = settings
        self._engine_manager = engine_manager
        self._runtime_settings = runtime_settings
        self._embedding_manager = embedding_manager
        self._active_downloads: set[str] = set()
        self._lock = asyncio.Lock()

    @property
    def models_dir(self) -> Path:
        """Return the configured local models directory."""
        return self._settings.litert_models_dir

    @property
    def cache_dir(self) -> Path:
        """Return the configured HuggingFace/LiteRT cache directory."""
        return self._settings.litert_cache_dir

    @property
    def active_downloads(self) -> frozenset[str]:
        """Return the set of target keys currently being downloaded."""
        return frozenset(self._active_downloads)

    def resolve_token(self, explicit_token: str | None) -> str | None:
        """Return explicit token, persisted global HF_TOKEN, or env ``HF_TOKEN``."""
        if explicit_token:
            return explicit_token
        if self._runtime_settings is not None:
            stored = self._runtime_settings.get_hf_token()
            if stored:
                return stored
        env_token = os.environ.get("HF_TOKEN")
        return env_token.strip() if env_token and env_token.strip() else None

    def redact_token(self, text: str, token: str | None = None) -> str:
        """Scrub any HuggingFace access token from log or error strings."""
        redacted = text
        stored = self._runtime_settings.get_hf_token() if self._runtime_settings else None
        for candidate in (token, stored, os.environ.get("HF_TOKEN")):
            if candidate:
                redacted = redacted.replace(candidate, "***")
        return redacted

    def validate_model_id(self, model_id: str) -> Path:
        """Validate ``model_id`` and return its safe resolved path inside ``models_dir``."""
        if not model_id or model_id in (".", "..") or "/" in model_id or "\\" in model_id:
            raise OpenAIError(
                f"Invalid model identifier '{model_id}'.",
                status_code=400,
                error_type="invalid_request_error",
                param="model_id",
                code="invalid_model_id",
            )
        base_dir = self.models_dir.resolve()
        candidate = self.models_dir / model_id
        if candidate.is_symlink():
            resolved = candidate.resolve()
            if not resolved.is_relative_to(base_dir):
                raise OpenAIError(
                    f"Invalid model identifier '{model_id}'.",
                    status_code=400,
                    error_type="invalid_request_error",
                    param="model_id",
                    code="invalid_model_id",
                )
        resolved_candidate = candidate.resolve()
        if not resolved_candidate.is_relative_to(base_dir) or resolved_candidate == base_dir:
            raise OpenAIError(
                f"Invalid model identifier '{model_id}'.",
                status_code=400,
                error_type="invalid_request_error",
                param="model_id",
                code="invalid_model_id",
            )
        return candidate

    def is_model_loaded(self, model_id: str, target_path: Path | None = None) -> bool:
        """Return True if ``model_id`` or ``target_path`` is currently loaded in EngineManager."""
        status = self._engine_manager.status
        if status.state == "ready" and status.active_model is not None:
            if status.active_model == model_id:
                return True
            if (
                target_path is not None
                and target_path.suffix == ".litertlm"
                and status.active_model == target_path.stem
            ):
                return True
        desc = self._engine_manager.active_descriptor
        if desc is not None and status.state in ("loading", "ready"):
            if desc.id == model_id:
                return True
            if target_path is not None:
                try:
                    return desc.path.resolve() == target_path.resolve()
                except OSError:
                    return False
        return False

    def is_downloading(self, target_key: str) -> bool:
        """Return True if a download is currently active for ``target_key``."""
        return target_key in self._active_downloads

    def resolve_target_key(self, payload: DownloadRequest) -> str:
        """Compute the canonical local target identifier for a download request."""
        if payload.filename:
            return Path(payload.filename).name
        return payload.repo_id.replace("/", "--")

    def validate_curated_request(self, payload: DownloadRequest) -> CuratedModelSpec:
        """Ensure ``payload`` matches one of the curated Gemma 4 E2B/E4B LiteRT-LM models."""
        spec = find_curated_model(payload.repo_id, payload.filename)
        if spec is None:
            raise OpenAIError(
                "Only curated Gemma 4 E2B and E4B LiteRT-LM models are allowed.",
                status_code=400,
                error_type="invalid_request_error",
                param="repo_id",
                code="model_not_allowed",
            )
        return spec

    def list_curated_catalog(self) -> list[CuratedModelInfo]:
        """Return the curated LiteRT-LM catalog enriched with local disk/engine state."""
        downloaded_by_id = {item.id: item for item in self.list_downloaded()}
        emb_loaded_id = (
            self._embedding_manager.status.active_model
            if self._embedding_manager is not None
            and self._embedding_manager.status.state == "ready"
            else None
        )
        catalog: list[CuratedModelInfo] = []
        for spec in CURATED_MODELS:
            disk = downloaded_by_id.get(spec.filename)
            is_loaded = (
                (spec.id == emb_loaded_id or Path(spec.filename).stem == emb_loaded_id)
                if spec.kind == "embedding" and emb_loaded_id is not None
                else (disk.loaded if disk is not None else False)
            )
            catalog.append(
                CuratedModelInfo(
                    id=spec.id,
                    name=spec.name,
                    repo_id=spec.repo_id,
                    filename=spec.filename,
                    parameter_size=spec.parameter_size,
                    description=spec.description,
                    kind=spec.kind,
                    downloaded=disk is not None,
                    downloading=self.is_downloading(spec.filename),
                    loaded=is_loaded,
                    size_bytes=disk.size_bytes if disk is not None else None,
                    created=disk.created if disk is not None else None,
                )
            )
        return catalog

    async def acquire_download_slot(self, target_key: str) -> None:
        """Reserve an active download slot or raise 409 Conflict if already downloading."""
        async with self._lock:
            if target_key in self._active_downloads:
                raise OpenAIError(
                    f"Model '{target_key}' is already being downloaded.",
                    status_code=409,
                    error_type="conflict_error",
                    param="repo_id",
                    code="download_in_progress",
                )
            self._active_downloads.add(target_key)

    async def release_download_slot(self, target_key: str) -> None:
        """Release an active download slot."""
        async with self._lock:
            self._active_downloads.discard(target_key)

    async def stream_download(
        self,
        request: Request,
        payload: DownloadRequest,
        *,
        slot_acquired: bool = False,
    ) -> AsyncIterator[str]:
        """Download a model from HuggingFace Hub and yield SSE progress frames."""
        self.validate_curated_request(payload)
        target_key = self.resolve_target_key(payload)
        if not slot_acquired:
            await self.acquire_download_slot(target_key)

        token = self.resolve_token(
            payload.token.get_secret_value() if payload.token is not None else None
        )
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[DownloadProgressEvent | None] = asyncio.Queue()
        cancel_event = threading.Event()
        tqdm_cls = _make_tqdm_class(
            loop=loop,
            queue=queue,
            repo_id=payload.repo_id,
            default_filename=payload.filename,
            cancel_event=cancel_event,
        )

        self.models_dir.mkdir(parents=True, exist_ok=True)
        self.cache_dir.mkdir(parents=True, exist_ok=True)

        logger.info(
            "Starting HuggingFace model download: repo_id=%s filename=%s revision=%s",
            payload.repo_id,
            payload.filename,
            payload.revision,
        )
        yield _sse_line(
            DownloadProgressEvent(
                event="started",
                status="starting",
                repo_id=payload.repo_id,
                filename=payload.filename,
                message=f"Starting download for {payload.repo_id}",
            )
        )

        def _run_download() -> str:
            if payload.filename:
                return hf_hub_download(
                    repo_id=payload.repo_id,
                    filename=payload.filename,
                    revision=payload.revision,
                    token=token,
                    local_dir=str(self.models_dir),
                    cache_dir=str(self.cache_dir),
                    tqdm_class=tqdm_cls,
                )
            snapshot_dir = self.models_dir / target_key
            return snapshot_download(
                repo_id=payload.repo_id,
                revision=payload.revision,
                token=token,
                local_dir=str(snapshot_dir),
                cache_dir=str(self.cache_dir),
                tqdm_class=tqdm_cls,
            )

        worker = asyncio.create_task(asyncio.to_thread(_run_download))

        def _on_worker_done(_task: asyncio.Task[str]) -> None:
            loop.call_soon_threadsafe(queue.put_nowait, None)

        worker.add_done_callback(_on_worker_done)

        try:
            while True:
                if await request.is_disconnected():
                    cancel_event.set()
                    logger.warning(
                        "Client disconnected; cancelling download for repo_id=%s",
                        payload.repo_id,
                    )
                    break

                try:
                    item = await asyncio.wait_for(queue.get(), timeout=0.5)
                except asyncio.TimeoutError:
                    if worker.done():
                        break
                    continue

                if item is None:
                    break
                yield _sse_line(item)

            if not cancel_event.is_set():
                try:
                    local_path = await worker
                except _DownloadCancelledError:
                    logger.info("Download cancelled for repo_id=%s", payload.repo_id)
                except Exception as exc:
                    safe_err = self.redact_token(str(exc), token)
                    logger.error(
                        "HuggingFace model download failed for repo_id=%s: %s",
                        payload.repo_id,
                        safe_err,
                    )
                    yield _sse_line(
                        DownloadProgressEvent(
                            event="error",
                            status="failed",
                            repo_id=payload.repo_id,
                            filename=payload.filename,
                            error=safe_err,
                            message="Model download failed.",
                        )
                    )
                else:
                    logger.info(
                        "Completed HuggingFace model download: repo_id=%s path=%s",
                        payload.repo_id,
                        local_path,
                    )
                    yield _sse_line(
                        DownloadProgressEvent(
                            event="completed",
                            status="completed",
                            repo_id=payload.repo_id,
                            filename=payload.filename,
                            percent=100.0,
                            local_path=str(local_path),
                            message="Model download completed.",
                        )
                    )
        finally:
            cancel_event.set()
            if not worker.done():
                worker.add_done_callback(lambda t: t.exception() if not t.cancelled() else None)
            await self.release_download_slot(target_key)

    def list_downloaded(self) -> list[DownloadedModelInfo]:
        """Scan ``Settings.litert_models_dir`` and return metadata for downloaded models."""
        if not self.models_dir.exists() or not self.models_dir.is_dir():
            return []

        items: list[DownloadedModelInfo] = []
        for entry in sorted(self.models_dir.iterdir(), key=lambda p: p.name.lower()):
            name = entry.name
            if name.startswith(".") or name in _IGNORED_DIR_NAMES:
                continue
            if entry.is_file() and name.endswith(_IGNORED_SUFFIXES):
                continue

            try:
                stat = entry.stat()
            except OSError:
                continue

            is_dir = entry.is_dir()
            if is_dir:
                size_bytes = sum(
                    f.stat().st_size
                    for f in entry.rglob("*")
                    if f.is_file() and not f.name.endswith(_IGNORED_SUFFIXES)
                )
            elif entry.is_file():
                size_bytes = stat.st_size
            else:
                continue

            items.append(
                DownloadedModelInfo(
                    id=name,
                    relative_path=name,
                    size_bytes=size_bytes,
                    created=int(stat.st_mtime),
                    is_directory=is_dir,
                    loaded=self.is_model_loaded(name, entry),
                )
            )
        logger.debug("Listed %d downloaded model(s) in %s", len(items), self.models_dir)
        return items

    def delete_model(self, model_id: str) -> DeleteModelResponse:
        """Delete a downloaded model file or directory from ``Settings.litert_models_dir``."""
        target = self.validate_model_id(model_id)

        if self.is_downloading(model_id):
            raise OpenAIError(
                f"Model '{model_id}' is currently being downloaded and cannot be deleted.",
                status_code=409,
                error_type="conflict_error",
                param="model_id",
                code="model_in_use",
            )

        if self.is_model_loaded(model_id, target):
            raise OpenAIError(
                f"Model '{model_id}' is currently loaded and cannot be deleted.",
                status_code=409,
                error_type="conflict_error",
                param="model_id",
                code="model_in_use",
            )

        if not target.exists():
            raise OpenAIError(
                f"The model '{model_id}' does not exist.",
                status_code=404,
                error_type="invalid_request_error",
                param="model_id",
                code="model_not_found",
            )

        if target.is_dir() and not target.is_symlink():
            shutil.rmtree(target)
        else:
            target.unlink()

        logger.info("Deleted downloaded model '%s' from %s", model_id, self.models_dir)
        return DeleteModelResponse(id=model_id, deleted=True)
