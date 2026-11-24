"""Application configuration loaded from environment variables and `.env`."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Runtime settings for the Berkelium LiteRT-LM OpenAI-compatible backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "berkelium-litert-lm"
    app_version: str = "0.1.0"
    app_env: Literal["development", "production"] = "development"

    # Server
    host: str = "0.0.0.0"
    port: int = Field(default=8742, ge=1, le=65535)
    reload: bool = False
    require_api_auth: bool = True
    cors_allow_origins: list[str] = Field(default_factory=list)

    # Models & Engine
    litert_models_dir: Path = _REPO_ROOT / "backend" / "static" / "models"
    litert_cache_dir: Path = _REPO_ROOT / "backend" / "static" / "cache"
    litert_model_path: Path | None = None
    litert_backend: Literal["auto", "gpu", "cpu"] = "auto"
    litert_mtp: Literal["auto", "on", "off"] = "auto"
    litert_gpu_probe: Literal["inprocess", "subprocess"] = "inprocess"
    litert_max_num_tokens: int | None = None

    # Concurrency & Limits
    max_concurrency: int = Field(default=1, ge=1)
    max_queue: int = Field(default=8, ge=0)
    request_timeout_seconds: float = Field(default=300.0, gt=0)
    max_media_bytes: int = Field(default=25 * 1024 * 1024, gt=0)
    max_video_frames: int = Field(default=16, ge=1, le=64)
    media_fetch_timeout_seconds: float = Field(default=15.0, gt=0)

    # Logging
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"
    log_format: Literal["text", "json"] = "text"
    log_payloads: bool = False
    log_file: Path | None = None

    # BetterAuth JWT / JWKS & Internal API Key Verification
    better_auth_url: str = "http://localhost:3000"
    better_auth_jwks_url: str | None = None
    better_auth_issuer: str | None = None
    better_auth_audience: str = "berkelium-api"
    internal_api_secret: str | None = None
    better_auth_secret: str = "berkelium-dev-secret-change-in-production-min-32-chars"
    api_key_cache_ttl_seconds: float = Field(default=30.0, ge=0.0)

    # Usage Analytics (DuckDB)
    analytics_db_path: Path = Path(__file__).resolve().parents[2] / "data" / "analytics.duckdb"
    analytics_retention_days: int = Field(default=90, ge=1)

    # Global Runtime Settings (HF_TOKEN)
    runtime_settings_path: Path = (
        Path(__file__).resolve().parents[2] / "data" / "runtime_settings.json"
    )

    @property
    def resolved_internal_api_secret(self) -> str:
        """Return the shared secret used for internal Next.js verification calls."""
        if self.internal_api_secret and self.internal_api_secret.strip():
            return self.internal_api_secret.strip()
        return self.better_auth_secret.strip()


def get_settings() -> Settings:
    """Return a fresh Settings instance."""
    return Settings()
