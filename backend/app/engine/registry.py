"""Model discovery and capability inspection for local ``.litertlm`` files."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from backend.app.services.model_catalog import find_curated_model_by_filename

logger = logging.getLogger("berkelium.engine.registry")

ModelKind = Literal["chat", "embedding"]


@dataclass(frozen=True)
class ModelCapabilities:
    """Modalities and features supported by a model."""

    text: bool = True
    vision: bool = False
    audio: bool = False
    video: bool = False
    reasoning: bool = True
    tools: bool = True
    embeddings: bool = False


@dataclass(frozen=True)
class ModelDescriptor:
    """Metadata for a discovered ``.litertlm`` model on disk."""

    id: str
    path: Path
    created: int
    capabilities: ModelCapabilities
    max_context_tokens: int | None = None
    kind: ModelKind = "chat"


def _resolve_kind(model_path: Path, sidecar_data: dict[str, Any] | None = None) -> ModelKind:
    """Determine whether ``model_path`` is a chat or embedding model."""
    if sidecar_data is not None:
        raw_kind = sidecar_data.get("kind")
        if raw_kind == "embedding":
            return "embedding"
        if raw_kind == "chat":
            return "chat"
    curated = find_curated_model_by_filename(model_path.name)
    if curated is not None:
        return curated.kind
    return "chat"


def _inspect_capabilities(
    model_path: Path,
) -> tuple[ModelCapabilities, int | None, ModelKind]:
    """Read capabilities and kind from ``<id>.json`` sidecar, catalog, or ``ModelInfo``."""
    sidecar = model_path.with_suffix(".json")
    if sidecar.is_file():
        try:
            data = json.loads(sidecar.read_text(encoding="utf-8"))
            kind = _resolve_kind(model_path, data if isinstance(data, dict) else None)
            is_embedding = kind == "embedding"
            caps = ModelCapabilities(
                text=bool(data.get("text", True)),
                vision=bool(data.get("vision", False)),
                audio=bool(data.get("audio", False)),
                video=bool(data.get("video", data.get("vision", False))),
                reasoning=bool(data.get("reasoning", not is_embedding)),
                tools=bool(data.get("tools", not is_embedding)),
                embeddings=bool(data.get("embeddings", is_embedding)),
            )
            max_ctx = data.get("max_context_tokens")
            return caps, int(max_ctx) if isinstance(max_ctx, int) else None, kind
        except Exception as exc:
            logger.warning("Failed to parse capability sidecar %s: %s", sidecar, exc)

    kind = _resolve_kind(model_path)
    is_embedding = kind == "embedding"
    try:
        import litert_lm

        info = litert_lm.ModelInfo(model_path)
        try:
            mods = info.input_modalities
            caps = ModelCapabilities(
                text=bool(getattr(mods, "text", True)),
                vision=bool(getattr(mods, "vision", False)),
                audio=bool(getattr(mods, "audio", False)),
                video=bool(getattr(mods, "video", False) or getattr(mods, "vision", False)),
                reasoning=not is_embedding,
                tools=not is_embedding,
                embeddings=is_embedding,
            )
            max_ctx = getattr(info, "max_context_tokens", None)
            return caps, int(max_ctx) if isinstance(max_ctx, int) else None, kind
        finally:
            info.close()
    except Exception as exc:
        logger.debug("ModelInfo unavailable for %s (%s); using defaults", model_path.name, exc)
        return (
            ModelCapabilities(
                reasoning=not is_embedding,
                tools=not is_embedding,
                embeddings=is_embedding,
            ),
            None,
            kind,
        )


class ModelRegistry:
    """Discovers ``.litertlm`` models in the configured directory without downloading."""

    def __init__(self, models_dir: Path, default_model_path: Path | None = None) -> None:
        self.models_dir = models_dir
        self.default_model_path = default_model_path

    def list_models(self) -> list[ModelDescriptor]:
        """Return all ``.litertlm`` models found in ``models_dir`` plus ``default_model_path``."""
        found: dict[str, ModelDescriptor] = {}
        if self.models_dir.is_dir():
            for path in sorted(self.models_dir.glob("*.litertlm")):
                if path.is_file():
                    caps, max_ctx, kind = _inspect_capabilities(path)
                    found[path.stem] = ModelDescriptor(
                        id=path.stem,
                        path=path,
                        created=int(path.stat().st_mtime),
                        capabilities=caps,
                        max_context_tokens=max_ctx,
                        kind=kind,
                    )

        if self.default_model_path is not None and self.default_model_path.is_file():
            stem = self.default_model_path.stem
            if stem not in found:
                caps, max_ctx, kind = _inspect_capabilities(self.default_model_path)
                found[stem] = ModelDescriptor(
                    id=stem,
                    path=self.default_model_path,
                    created=int(self.default_model_path.stat().st_mtime),
                    capabilities=caps,
                    max_context_tokens=max_ctx,
                    kind=kind,
                )

        return list(found.values())

    def get(self, model_id: str) -> ModelDescriptor | None:
        """Find a model descriptor by ID (filename stem)."""
        for item in self.list_models():
            if item.id == model_id:
                return item
        return None

    def get_embedding(self, model_id: str) -> ModelDescriptor | None:
        """Find an embedding model descriptor by ID, or ``None`` if absent or not embedding."""
        desc = self.get(model_id)
        if desc is not None and desc.kind == "embedding":
            return desc
        return None

    def pick_default(self) -> ModelDescriptor | None:
        """Select the configured default chat model or the first chat model in ``models_dir``."""
        if self.default_model_path is not None:
            if self.default_model_path.is_file():
                caps, max_ctx, kind = _inspect_capabilities(self.default_model_path)
                if kind != "chat":
                    return None
                return ModelDescriptor(
                    id=self.default_model_path.stem,
                    path=self.default_model_path,
                    created=int(self.default_model_path.stat().st_mtime),
                    capabilities=caps,
                    max_context_tokens=max_ctx,
                    kind=kind,
                )
            return None
        chat_models = [m for m in self.list_models() if m.kind == "chat"]
        return chat_models[0] if chat_models else None
