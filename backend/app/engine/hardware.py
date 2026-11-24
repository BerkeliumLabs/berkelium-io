"""Hardware backend (GPU/CPU) and MTP speculative decoding selection."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from backend.app.config import Settings

logger = logging.getLogger("berkelium.engine.hardware")


@dataclass(frozen=True)
class HardwareDecision:
    """Resolved backend and MTP configuration with human-readable reasons."""

    backend_name: Literal["gpu", "cpu"]
    mtp_enabled: bool
    backend_reason: str
    mtp_reason: str


def detect_gpu_hint() -> tuple[bool, str]:
    """Check lightweight OS/driver hints for GPU availability without loading a model."""
    if shutil.which("nvidia-smi"):
        try:
            proc = subprocess.run(
                ["nvidia-smi", "-L"],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                first_line = proc.stdout.strip().splitlines()[0]
                return True, f"NVIDIA GPU detected ({first_line})"
        except Exception as exc:
            logger.debug("nvidia-smi probe failed: %s", exc)

    if sys.platform.startswith("linux"):
        if any(Path(p).exists() for p in ("/dev/nvidia0", "/dev/dri/renderD128")):
            return True, "Linux GPU device node present (/dev/nvidia0 or /dev/dri/renderD128)"
        return False, "No GPU device nodes or nvidia-smi found on Linux"

    if sys.platform == "win32":
        # Windows LiteRT-LM GPU backend uses DirectML/Vulkan/OpenCL; allow attempting GPU in auto.
        if os.environ.get("CUDA_VISIBLE_DEVICES") == "-1":
            return False, "CUDA_VISIBLE_DEVICES=-1 disables GPU"
        return True, "Windows host detected; GPU backend eligible for auto-probe"

    if sys.platform == "darwin":
        return True, "macOS host detected; GPU backend eligible for auto-probe"

    return False, f"Unsupported platform '{sys.platform}' for GPU auto-detection"


def resolve_hardware_decision(settings: Settings) -> HardwareDecision:
    """Determine target backend (gpu|cpu) and MTP setting from config and host hints."""
    if settings.litert_backend == "cpu":
        backend_name: Literal["gpu", "cpu"] = "cpu"
        backend_reason = "Forced CPU via LITERT_BACKEND=cpu"
    elif settings.litert_backend == "gpu":
        backend_name = "gpu"
        backend_reason = "Forced GPU via LITERT_BACKEND=gpu"
    else:
        gpu_ok, hint = detect_gpu_hint()
        backend_name = "gpu" if gpu_ok else "cpu"
        backend_reason = hint

    if settings.litert_mtp == "off":
        mtp_enabled = False
        mtp_reason = "Disabled via LITERT_MTP=off"
    elif settings.litert_mtp == "on":
        mtp_enabled = True
        mtp_reason = "Forced on via LITERT_MTP=on"
    elif backend_name == "gpu":
        mtp_enabled = True
        mtp_reason = "Auto-enabled MTP for GPU backend"
    else:
        mtp_enabled = False
        mtp_reason = "Skipped MTP on CPU backend"

    logger.info(
        "Hardware plan: backend=%s (%s) | mtp=%s (%s)",
        backend_name,
        backend_reason,
        mtp_enabled,
        mtp_reason,
    )
    return HardwareDecision(
        backend_name=backend_name,
        mtp_enabled=mtp_enabled,
        backend_reason=backend_reason,
        mtp_reason=mtp_reason,
    )


def build_litert_backend(backend_name: Literal["gpu", "cpu"]) -> Any:
    """Instantiate the corresponding ``litert_lm.Backend`` object."""
    import litert_lm

    if backend_name == "gpu":
        return litert_lm.Backend.GPU()
    return litert_lm.Backend.CPU()


def probe_gpu_subprocess(model_path: Path, cache_dir: Path) -> tuple[bool, str]:
    """Optionally probe GPU engine initialization in a child process to guard native crashes."""
    code = (
        "import sys, litert_lm; "
        "e = litert_lm.Engine(sys.argv[1], backend=litert_lm.Backend.GPU(), cache_dir=sys.argv[2]); "
        "e.close()"
    )
    try:
        proc = subprocess.run(
            [sys.executable, "-c", code, str(model_path), str(cache_dir)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if proc.returncode == 0:
            return True, "Subprocess GPU probe succeeded"
        detail = (proc.stderr or proc.stdout or f"exit code {proc.returncode}").strip()
        return False, f"Subprocess GPU probe failed: {detail[:300]}"
    except Exception as exc:
        return False, f"Subprocess GPU probe error: {exc}"
