"""Unit tests for ``ModelRegistry`` kind resolution and default chat selection."""

from __future__ import annotations

import json
from pathlib import Path

from backend.app.engine.registry import ModelRegistry


def test_registry_resolves_embedding_kind_from_catalog(tmp_path: Path) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "embeddinggemma-2-740m.litertlm").write_bytes(b"emb")
    (mdir / "zeta-chat.litertlm").write_bytes(b"chat")

    reg = ModelRegistry(models_dir=mdir)
    emb = reg.get("embeddinggemma-2-740m")
    assert emb is not None
    assert emb.kind == "embedding"
    assert emb.capabilities.embeddings is True
    assert emb.capabilities.tools is False
    assert emb.capabilities.reasoning is False

    assert reg.get_embedding("embeddinggemma-2-740m") is not None
    assert reg.get_embedding("zeta-chat") is None

    # pick_default must skip embedding model even though it sorts first alphabetically.
    default = reg.pick_default()
    assert default is not None
    assert default.id == "zeta-chat"
    assert default.kind == "chat"


def test_registry_resolves_kind_from_sidecar_json(tmp_path: Path) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "custom-emb.litertlm").write_bytes(b"emb")
    (mdir / "custom-emb.json").write_text(
        json.dumps({"kind": "embedding", "max_context_tokens": 2048}),
        encoding="utf-8",
    )

    reg = ModelRegistry(models_dir=mdir)
    desc = reg.get("custom-emb")
    assert desc is not None
    assert desc.kind == "embedding"
    assert desc.max_context_tokens == 2048
    assert reg.pick_default() is None
