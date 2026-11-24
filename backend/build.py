"""Backend build validation script invoked by ``pnpm build:fastapi``."""

from __future__ import annotations

import importlib
import sys
from pathlib import Path

_REPO_ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    """Validate backend imports and ensure runtime static directories exist."""
    if str(_REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(_REPO_ROOT))

    for module_name in ("litert_lm", "backend.app.factory"):
        try:
            importlib.import_module(module_name)
        except Exception as exc:
            print(f"[build:fastapi] Failed to import {module_name}: {exc}", file=sys.stderr)
            return 1

    for rel in ("backend/static/models", "backend/static/cache"):
        target = _REPO_ROOT / rel
        target.mkdir(parents=True, exist_ok=True)

    print("[build:fastapi] Backend validation passed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
