"""Curated allowlist of supported Gemma 4 LiteRT-LM models."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class CuratedModelSpec:
    """Immutable specification for an allowed downloadable LiteRT-LM model."""

    id: str
    name: str
    repo_id: str
    filename: str
    parameter_size: str
    description: str


CURATED_MODELS: tuple[CuratedModelSpec, ...] = (
    CuratedModelSpec(
        id="gemma-4-e2b-it",
        name="Gemma 4 E2B Instruct",
        repo_id="litert-community/gemma-4-E2B-it-litert-lm",
        filename="gemma-4-E2B-it.litertlm",
        parameter_size="E2B",
        description="Compact multimodal Gemma 4 E2B LiteRT-LM model optimized for fast local inference.",
    ),
    CuratedModelSpec(
        id="gemma-4-e4b-it",
        name="Gemma 4 E4B Instruct",
        repo_id="litert-community/gemma-4-E4B-it-litert-lm",
        filename="gemma-4-E4B-it.litertlm",
        parameter_size="E4B",
        description="Higher-capacity multimodal Gemma 4 E4B LiteRT-LM model for richer reasoning and quality.",
    ),
)


def find_curated_model(repo_id: str, filename: str | None) -> CuratedModelSpec | None:
    """Return the matching curated model spec or ``None`` if not allowlisted."""
    if not filename:
        return None
    for spec in CURATED_MODELS:
        if spec.repo_id == repo_id and spec.filename == filename:
            return spec
    return None
