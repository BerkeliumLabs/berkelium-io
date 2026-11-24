"""Unit tests for ``backend.app.engine.embedding_manager``."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import litert_lm
import pytest

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.engine.embedding_manager import EmbeddingEngineManager, EmbeddingStatus
from backend.tests.conftest import FakeEmbeddingEngine


def _make_settings(tmp_path: Path, *, backend: str = "cpu") -> Settings:
    mdir = tmp_path / "models"
    mdir.mkdir(exist_ok=True)
    cdir = tmp_path / "cache"
    cdir.mkdir(exist_ok=True)
    return Settings(
        litert_models_dir=mdir,
        litert_cache_dir=cdir,
        litert_backend=backend,  # type: ignore[arg-type]
        litert_mtp="off",
        analytics_db_path=tmp_path / "analytics.duckdb",
    )


@pytest.mark.asyncio
async def test_ensure_model_missing_raises_404(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path)
    mgr = EmbeddingEngineManager(cfg, engine_factory=lambda *_args: FakeEmbeddingEngine())
    with pytest.raises(OpenAIError) as exc_info:
        await mgr.ensure_model("embeddinggemma-2-740m")
    assert exc_info.value.status_code == 404
    assert exc_info.value.code == "model_not_found"
    assert exc_info.value.param == "model"


@pytest.mark.asyncio
async def test_ensure_model_chat_model_raises_400(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path)
    (cfg.litert_models_dir / "gemma-4-test.litertlm").write_bytes(b"chat")
    mgr = EmbeddingEngineManager(cfg, engine_factory=lambda *_args: FakeEmbeddingEngine())
    with pytest.raises(OpenAIError) as exc_info:
        await mgr.ensure_model("gemma-4-test")
    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "model_not_embedding"


@pytest.mark.asyncio
async def test_ensure_model_loading_raises_503_with_retry_after(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path)
    mgr = EmbeddingEngineManager(cfg, engine_factory=lambda *_args: FakeEmbeddingEngine())
    mgr._status = EmbeddingStatus(state="loading", active_model="embeddinggemma-2-740m")
    with pytest.raises(OpenAIError) as exc_info:
        await mgr.ensure_model("embeddinggemma-2-740m")
    assert exc_info.value.status_code == 503
    assert exc_info.value.code == "model_loading"
    assert exc_info.value.headers.get("Retry-After") == "2"


@pytest.mark.asyncio
async def test_ensure_model_load_failure_is_503_and_retryable(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path)
    (cfg.litert_models_dir / "embeddinggemma-2-740m.litertlm").write_bytes(b"emb")
    attempts = 0
    fake = FakeEmbeddingEngine()

    def flaky_factory(*_args: Any) -> FakeEmbeddingEngine:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise RuntimeError("corrupt bundle")
        return fake

    mgr = EmbeddingEngineManager(cfg, engine_factory=flaky_factory)
    with pytest.raises(OpenAIError) as exc_info:
        await mgr.ensure_model("embeddinggemma-2-740m")
    assert exc_info.value.status_code == 503
    assert exc_info.value.code == "model_load_failed"
    assert mgr.status.state == "error"

    # Subsequent call retries and succeeds.
    engine, desc, status = await mgr.ensure_model("embeddinggemma-2-740m")
    assert engine is fake
    assert desc.id == "embeddinggemma-2-740m"
    assert status.state == "ready"
    await mgr.close()
    assert fake.closed is True


@pytest.mark.asyncio
async def test_ensure_model_gpu_auto_falls_back_to_cpu(tmp_path: Path) -> None:
    cfg = _make_settings(tmp_path, backend="auto")
    (cfg.litert_models_dir / "embeddinggemma-2-740m.litertlm").write_bytes(b"emb")
    seen_backends: list[str] = []
    fake = FakeEmbeddingEngine()

    def gpu_fail_factory(_path: Path, backend: str, _cfg: Settings) -> FakeEmbeddingEngine:
        seen_backends.append(backend)
        if backend == "gpu":
            raise RuntimeError("no GPU delegate")
        return fake

    mgr = EmbeddingEngineManager(cfg, engine_factory=gpu_fail_factory)
    _, _, status = await mgr.ensure_model("embeddinggemma-2-740m")
    assert status.state == "ready"
    assert status.backend == "cpu"
    assert "cpu" in seen_backends


@pytest.mark.asyncio
async def test_ensure_model_unsupported_runtime_raises_501(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = _make_settings(tmp_path)
    (cfg.litert_models_dir / "embeddinggemma-2-740m.litertlm").write_bytes(b"emb")
    monkeypatch.delattr(litert_lm, "EmbeddingEngine", raising=False)
    mgr = EmbeddingEngineManager(cfg)
    with pytest.raises(OpenAIError) as exc_info:
        await mgr.ensure_model("embeddinggemma-2-740m")
    assert exc_info.value.status_code == 501
    assert exc_info.value.code == "embeddings_unsupported"
    assert mgr.status.state == "unsupported"
