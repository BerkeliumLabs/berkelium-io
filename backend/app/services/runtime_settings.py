"""Server-side runtime settings persistence (e.g. global HF_TOKEN)."""

from __future__ import annotations

import contextlib
import json
import logging
import os
import threading
from pathlib import Path

from backend.app.schemas.models import RuntimeSettingsResponse

logger = logging.getLogger("berkelium.services.runtime_settings")


def mask_secret(secret: str | None) -> str | None:
    """Return a non-reversible masked hint for display, or ``None`` if unset."""
    if not secret:
        return None
    cleaned = secret.strip()
    if not cleaned:
        return None
    if len(cleaned) <= 8:
        return "****"
    return f"{cleaned[:4]}...{cleaned[-4:]}"


class RuntimeSettingsService:
    """Manages persistent runtime settings in ``backend/data/runtime_settings.json``."""

    def __init__(self, settings_path: Path) -> None:
        self._path = settings_path
        self._lock = threading.Lock()
        self._hf_token: str | None = self._load_from_disk()

    @property
    def path(self) -> Path:
        """Return the backing JSON file path."""
        return self._path

    def _load_from_disk(self) -> str | None:
        if not self._path.is_file():
            return None
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except Exception as exc:
            logger.warning("Failed to read runtime settings from %s: %s", self._path, exc)
            return None
        if not isinstance(raw, dict):
            return None
        token = raw.get("hf_token")
        return token.strip() if isinstance(token, str) and token.strip() else None

    def _write_to_disk(self, hf_token: str | None) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        payload = {"hf_token": hf_token} if hf_token else {}
        tmp_path = self._path.with_suffix(".tmp")
        tmp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        with contextlib.suppress(OSError):
            os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, self._path)

    def get_hf_token(self) -> str | None:
        """Return the configured global ``HF_TOKEN`` if set."""
        with self._lock:
            return self._hf_token

    def get_status(self) -> RuntimeSettingsResponse:
        """Return masked configuration status without exposing plaintext secrets."""
        with self._lock:
            token = self._hf_token
        return RuntimeSettingsResponse(
            hf_token_configured=token is not None,
            hf_token_hint=mask_secret(token),
        )

    def set_hf_token(self, token: str | None) -> RuntimeSettingsResponse:
        """Persist or clear the global ``HF_TOKEN``."""
        cleaned = token.strip() if token and token.strip() else None
        with self._lock:
            self._write_to_disk(cleaned)
            self._hf_token = cleaned
        logger.info("Updated global HF_TOKEN setting (configured=%s)", cleaned is not None)
        return self.get_status()

    def clear_hf_token(self) -> RuntimeSettingsResponse:
        """Remove any persisted global ``HF_TOKEN``."""
        return self.set_hf_token(None)
