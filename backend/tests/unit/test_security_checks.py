"""Unit tests for startup security and configuration checks."""

from __future__ import annotations

import logging
from pathlib import Path

import pytest

from backend.app.config import Settings
from backend.app.core.security_checks import (
    DEFAULT_BETTER_AUTH_SECRET,
    DEFAULT_SUPER_ADMIN_PASSWORD,
    run_security_checks,
)


def _settings(tmp_path: Path, **overrides: object) -> Settings:
    return Settings(
        litert_models_dir=tmp_path / "models",
        litert_cache_dir=tmp_path / "cache",
        analytics_db_path=tmp_path / "analytics.duckdb",
        **overrides,  # type: ignore[arg-type]
    )


def test_production_fails_on_default_secret(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SUPER_ADMIN_PASSWORD", "StrongPass!98765")
    cfg = _settings(
        tmp_path,
        app_env="production",
        better_auth_secret=DEFAULT_BETTER_AUTH_SECRET,
    )
    with pytest.raises(RuntimeError, match="BETTER_AUTH_SECRET"):
        run_security_checks(cfg)


def test_production_fails_on_default_password(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SUPER_ADMIN_PASSWORD", DEFAULT_SUPER_ADMIN_PASSWORD)
    cfg = _settings(
        tmp_path,
        app_env="production",
        better_auth_secret="a-real-32-plus-character-random-secret-value-1234",
    )
    with pytest.raises(RuntimeError, match="SUPER_ADMIN_PASSWORD"):
        run_security_checks(cfg)


def test_production_succeeds_with_strong_secrets(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("SUPER_ADMIN_PASSWORD", "StrongPass!98765")
    cfg = _settings(
        tmp_path,
        app_env="production",
        better_auth_secret="a-real-32-plus-character-random-secret-value-1234",
    )
    run_security_checks(cfg)


def test_development_warns_only_on_defaults(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.delenv("SUPER_ADMIN_PASSWORD", raising=False)
    cfg = _settings(tmp_path, app_env="development")
    with caplog.at_level(logging.WARNING, logger="berkelium.security"):
        run_security_checks(cfg)
    assert any("BETTER_AUTH_SECRET" in rec.message for rec in caplog.records)
    assert any("SUPER_ADMIN_PASSWORD" in rec.message for rec in caplog.records)


def test_open_auth_on_non_loopback_logs_critical(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("SUPER_ADMIN_PASSWORD", "StrongPass!98765")
    cfg = _settings(
        tmp_path,
        app_env="development",
        host="0.0.0.0",
        require_api_auth=False,
        better_auth_secret="a-real-32-plus-character-random-secret-value-1234",
    )
    with caplog.at_level(logging.WARNING, logger="berkelium.security"):
        run_security_checks(cfg)
    criticals = [r for r in caplog.records if r.levelno == logging.CRITICAL]
    assert len(criticals) == 1
    assert "non-loopback" in criticals[0].message


def test_cors_wildcard_rejected(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SUPER_ADMIN_PASSWORD", "StrongPass!98765")
    cfg = _settings(
        tmp_path,
        cors_allow_origins=["*"],
        better_auth_secret="a-real-32-plus-character-random-secret-value-1234",
    )
    with pytest.raises(ValueError, match="CORS_ALLOW_ORIGINS"):
        run_security_checks(cfg)
