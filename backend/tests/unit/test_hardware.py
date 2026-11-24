"""Unit tests for US6: GPU/CPU hardware auto-detection and MTP fallbacks."""

from __future__ import annotations

from pathlib import Path

import pytest

from backend.app.config import Settings
from backend.app.engine.hardware import resolve_hardware_decision
from backend.app.engine.manager import EngineManager


def test_cpu_override_skips_mtp(tmp_path: Path) -> None:
    cfg = Settings(
        litert_models_dir=tmp_path,
        litert_cache_dir=tmp_path,
        litert_backend="cpu",
        litert_mtp="auto",
    )
    dec = resolve_hardware_decision(cfg)
    assert dec.backend_name == "cpu"
    assert dec.mtp_enabled is False


@pytest.mark.asyncio
async def test_gpu_fallback_to_cpu_and_mtp_retry(tmp_path: Path) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "m1.litertlm").write_bytes(b"fake")
    cfg = Settings(
        litert_models_dir=mdir,
        litert_cache_dir=tmp_path / "cache",
        litert_backend="gpu",
        litert_mtp="auto",
    )
    calls: list[tuple[str, bool]] = []

    def flaky_factory(_path, backend_name, mtp_enabled, _settings):
        calls.append((backend_name, mtp_enabled))
        if mtp_enabled:
            raise RuntimeError("MTP drafter not supported by model")
        return object()

    manager = EngineManager(cfg, engine_factory=flaky_factory)
    _, _, status = await manager.ensure_model("m1")
    assert calls == [("gpu", True), ("gpu", False)]
    assert status.backend == "gpu"
    assert status.mtp_enabled is False

    # Now test auto GPU -> CPU fallback when GPU init fails completely
    cfg_auto = Settings(
        litert_models_dir=mdir,
        litert_cache_dir=tmp_path / "cache",
        litert_backend="auto",
        litert_mtp="auto",
    )
    calls2: list[tuple[str, bool]] = []

    def gpu_fail_factory(_path, backend_name, mtp_enabled, _settings):
        calls2.append((backend_name, mtp_enabled))
        if backend_name == "gpu":
            raise RuntimeError("No Vulkan device")
        return object()

    manager2 = EngineManager(cfg_auto, engine_factory=gpu_fail_factory)
    _, _, status2 = await manager2.ensure_model("m1")
    assert status2.backend == "cpu"
    assert status2.mtp_enabled is False
    assert ("cpu", False) in calls2
