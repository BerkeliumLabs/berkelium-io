"""Unit tests for ``backend.app.services.model_catalog``."""

from __future__ import annotations

from backend.app.services.model_catalog import (
    CURATED_MODELS,
    find_curated_model,
    find_curated_model_by_filename,
)


def test_curated_models_includes_embeddinggemma() -> None:
    emb = find_curated_model(
        "litert-community/embeddinggemma-2-740m-litert-lm",
        "embeddinggemma-2-740m.litertlm",
    )
    assert emb is not None
    assert emb.id == "embeddinggemma-2-740m"
    assert emb.kind == "embedding"
    assert emb.parameter_size == "740M"


def test_curated_chat_models_have_chat_kind() -> None:
    chat_models = [m for m in CURATED_MODELS if m.kind == "chat"]
    assert len(chat_models) >= 2
    assert find_curated_model_by_filename("embeddinggemma-2-740m.litertlm") is not None
