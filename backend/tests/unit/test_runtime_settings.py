"""Unit tests for RuntimeSettingsService (global HF_TOKEN persistence & masking)."""

from __future__ import annotations

from pathlib import Path

from backend.app.services.runtime_settings import RuntimeSettingsService, mask_secret


def test_mask_secret() -> None:
    assert mask_secret(None) is None
    assert mask_secret("   ") is None
    assert mask_secret("short") == "****"
    assert mask_secret("hf_1234567890abcd") == "hf_1...abcd"


def test_runtime_settings_save_persist_and_clear(tmp_path: Path) -> None:
    settings_file = tmp_path / "data" / "runtime_settings.json"
    svc = RuntimeSettingsService(settings_file)
    initial = svc.get_status()
    assert initial.hf_token_configured is False
    assert initial.hf_token_hint is None

    updated = svc.set_hf_token("  hf_secret_token_9999  ")
    assert updated.hf_token_configured is True
    assert updated.hf_token_hint == "hf_s...9999"
    assert settings_file.is_file()

    # Reload from disk in a fresh instance
    reloaded = RuntimeSettingsService(settings_file)
    assert reloaded.get_hf_token() == "hf_secret_token_9999"
    assert reloaded.get_status().hf_token_configured is True

    cleared = reloaded.clear_hf_token()
    assert cleared.hf_token_configured is False
    assert cleared.hf_token_hint is None
    assert reloaded.get_hf_token() is None
