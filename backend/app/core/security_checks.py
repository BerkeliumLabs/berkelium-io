"""Startup security and configuration checks for the Berkelium backend."""

from __future__ import annotations

import logging
import os

from backend.app.config import Settings

logger = logging.getLogger("berkelium.security")

DEFAULT_BETTER_AUTH_SECRET = "berkelium-dev-secret-change-in-production-min-32-chars"
PLACEHOLDER_BETTER_AUTH_SECRET = "replace-with-a-32-char-random-secret"
DEFAULT_SUPER_ADMIN_PASSWORD = "ChangeMe123!"
_LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})


def _is_loopback(host: str) -> bool:
    return host.strip().lower() in _LOOPBACK_HOSTS


def run_security_checks(settings: Settings) -> None:
    """Validate startup secrets, auth mode, and CORS configuration."""
    if "*" in settings.cors_allow_origins:
        raise ValueError(
            "CORS_ALLOW_ORIGINS cannot contain '*' when credentials are enabled. "
            "Specify explicit origin URLs instead."
        )

    if not settings.require_api_auth:
        if _is_loopback(settings.host):
            logger.warning(
                "REQUIRE_API_AUTH=false: inference endpoints (/v1/*) are unauthenticated on %s.",
                settings.host,
            )
        else:
            logger.critical(
                "REQUIRE_API_AUTH=false on non-loopback host '%s': inference endpoints (/v1/*) "
                "are exposed without authentication.",
                settings.host,
            )

    secret = settings.better_auth_secret.strip()
    secret_insecure = not secret or secret in (
        DEFAULT_BETTER_AUTH_SECRET,
        PLACEHOLDER_BETTER_AUTH_SECRET,
    )

    super_admin_pw = os.environ.get("SUPER_ADMIN_PASSWORD", "").strip()
    pw_insecure = not super_admin_pw or super_admin_pw == DEFAULT_SUPER_ADMIN_PASSWORD

    if settings.app_env == "production":
        if secret_insecure:
            raise RuntimeError(
                "BETTER_AUTH_SECRET must be set to a strong, non-default value in production "
                "(APP_ENV=production)."
            )
        if pw_insecure:
            raise RuntimeError(
                "SUPER_ADMIN_PASSWORD must be set to a non-default value in production "
                "(APP_ENV=production)."
            )
    else:
        if secret_insecure:
            logger.warning(
                "BETTER_AUTH_SECRET is using a development default; set a random 32+ char secret "
                "before deploying."
            )
        if pw_insecure:
            logger.warning(
                "SUPER_ADMIN_PASSWORD is unset or using the default; set a strong password "
                "before deploying."
            )
