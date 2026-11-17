"""Model discovery and capability inspection for local ``.litertlm`` files."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from pathlib import Path

logger = logging.getLogger("berkelium.engine.registry")


@dataclass(frozen=True)
class ModelCapabilities:
    """Modalities and features supported by a model."""

    text: bool = True
    vision: bool = False
    audio: bool = False
    video: bool = False
    reasoning: bool = True
    tools: bool = True


@dataclass(frozen=True)
class ModelDescriptor:
    """Metadata for a discovered ``.litertlm`` model on disk."""

    id: str
    path: Path
    created: int
    capabilities: ModelCapabilities
    max_context_tokens: int | None = None


def _inspect_capabilities(model_path: Path) -> tuple[ModelCapabilities, int | None]:
    """Read capabilities from ``<id>.json`` sidecar, falling back to ``litert_lm.ModelInfo``."""
    sidecar = model_path.with_suffix(".json")
    if sidecar.is_file():
        try:
            data = json.loads(sidecar.read_text(encoding="utf-8"))
            caps = ModelCapabilities(
                text=bool(data.get("text", True)),
                vision=bool(data.get("vision", False)),
                audio=bool(data.get("audio", False)),
                video=bool(data.get("video", data.get("vision", False))),
                reasoning=bool(data.get("reasoning", True)),
                tools=bool(data.get("tools", True)),
            )
            max_ctx = data.get("max_context_tokens")
            return caps, int(max_ctx) if isinstance(max_ctx, int) else None
        except Exception as exc:
            logger.warning("Failed to parse capability sidecar %s: %s", sidecar, exc)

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
                reasoning=True,
                tools=True,
            )
            max_ctx = getattr(info, "max_context_tokens", None)
            return caps, int(max_ctx) if isinstance(max_ctx, int) else None
        finally:
            info.close()
    except Exception as exc:
        logger.debug("ModelInfo unavailable for %s (%s); using defaults", model_path.name, exc)
        return ModelCapabilities(), None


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
                    caps, max_ctx = _inspect_capabilities(path)
                    found[path.stem] = ModelDescriptor(
                        id=path.stem,
                        path=path,
                        created=int(path.stat().st_mtime),
                        capabilities=caps,
                        max_context_tokens=max_ctx,
                    )

        if self.default_model_path is not None and self.default_model_path.is_file():
            stem = self.default_model_path.stem
            if stem not in found:
                caps, max_ctx = _inspect_capabilities(self.default_model_path)
                found[stem] = ModelDescriptor(
                    id=stem,
                    path=self.default_model_path,
                    created=int(self.default_model_path.stat().st_mtime),
                    capabilities=caps,
                    max_context_tokens=max_ctx,
                )

        return list(found.values())

    def get(self, model_id: str) -> ModelDescriptor | None:
        """Find a model descriptor by ID (filename stem)."""
        for item in self.list_models():
            if item.id == model_id:
                return item
        return None

    def pick_default(self) -> ModelDescriptor | None:
        """Select the configured default model or the first model in ``models_dir``."""
        if self.default_model_path is not None:
            if self.default_model_path.is_file():
                caps, max_ctx = _inspect_capabilities(self.default_model_path)
                return ModelDescriptor(
                    id=self.default_model_path.stem,
                    path=self.default_model_path,
                    created=int(self.default_model_path.stat().st_mtime),
                    capabilities=caps,
                    max_context_tokens=max_ctx,
                )
            return None
        models = self.list_models()
        return models[0] if models else None
