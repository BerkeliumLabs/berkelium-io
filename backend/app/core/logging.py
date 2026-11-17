"""Project-wide structured logging standard for Berkelium backend services."""

from __future__ import annotations

import json
import logging
import logging.config
from contextvars import ContextVar
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.app.config import Settings

request_id_var: ContextVar[str] = ContextVar("request_id", default="-")


class RequestIdFilter(logging.Filter):
    """Inject the current correlation ``request_id`` into every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        """Attach ``request_id`` attribute to ``record``."""
        record.request_id = request_id_var.get()
        return True


class JsonFormatter(logging.Formatter):
    """Emit structured single-line JSON log records."""

    def format(self, record: logging.LogRecord) -> str:
        """Serialize a log record into JSON."""
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "request_id": getattr(record, "request_id", "-"),
            "message": record.getMessage(),
        }
        if record.exc_info:
            payload["traceback"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(settings: Settings) -> None:
    """Configure central logging for app, uvicorn, and optional rotating file output."""
    handlers: dict[str, Any] = {
        "console": {
            "class": "logging.StreamHandler",
            "level": settings.log_level,
            "formatter": settings.log_format,
            "filters": ["request_id"],
            "stream": "ext://sys.stdout",
        }
    }
    root_handlers = ["console"]

    if settings.log_file is not None:
        log_path = Path(settings.log_file)
        log_path.parent.mkdir(parents=True, exist_ok=True)
        handlers["file"] = {
            "class": "logging.handlers.RotatingFileHandler",
            "level": settings.log_level,
            "formatter": settings.log_format,
            "filters": ["request_id"],
            "filename": str(log_path),
            "maxBytes": 10 * 1024 * 1024,
            "backupCount": 5,
            "encoding": "utf-8",
        }
        root_handlers.append("file")

    config: dict[str, Any] = {
        "version": 1,
        "disable_existing_loggers": False,
        "filters": {
            "request_id": {"()": RequestIdFilter},
        },
        "formatters": {
            "text": {
                "format": "%(asctime)s | %(levelname)-8s | %(name)s | req=%(request_id)s | %(message)s",
                "datefmt": "%Y-%m-%dT%H:%M:%S%z",
            },
            "json": {
                "()": JsonFormatter,
            },
        },
        "handlers": handlers,
        "root": {
            "level": settings.log_level,
            "handlers": root_handlers,
        },
        "loggers": {
            "uvicorn": {"level": settings.log_level, "handlers": root_handlers, "propagate": False},
            "uvicorn.error": {
                "level": settings.log_level,
                "handlers": root_handlers,
                "propagate": False,
            },
            "uvicorn.access": {
                "level": settings.log_level,
                "handlers": root_handlers,
                "propagate": False,
            },
            "httpx": {"level": "WARNING"},
        },
    }
    logging.config.dictConfig(config)
    configure_litert_logging(settings.log_level)


def configure_litert_logging(log_level: str) -> None:
    """Sync LiteRT-LM native log severity with the application log level."""
    logger = logging.getLogger("berkelium.logging")
    try:
        import litert_lm

        mapping = {
            "DEBUG": litert_lm.LogSeverity.DEBUG,
            "INFO": litert_lm.LogSeverity.INFO,
            "WARNING": litert_lm.LogSeverity.WARNING,
            "ERROR": litert_lm.LogSeverity.ERROR,
            "CRITICAL": litert_lm.LogSeverity.FATAL,
        }
        severity = mapping.get(log_level.upper(), litert_lm.LogSeverity.INFO)
        litert_lm.set_min_log_severity(severity)
    except Exception as exc:  # pragma: no cover - defensive when litert_lm unavailable
        logger.debug("Could not set LiteRT-LM native log severity: %s", exc)


def log_startup_banner(settings: Settings) -> None:
    """Log clear service configuration at startup."""
    logger = logging.getLogger("berkelium.startup")
    logger.info(
        "Starting %s v%s | host=%s port=%d | models_dir=%s | cache_dir=%s | backend=%s | mtp=%s",
        settings.app_name,
        settings.app_version,
        settings.host,
        settings.port,
        settings.litert_models_dir.resolve(),
        settings.litert_cache_dir.resolve(),
        settings.litert_backend,
        settings.litert_mtp,
    )


def log_state_guidance(
    state: str,
    models_dir: Path,
    model_id: str | None = None,
    error: str | None = None,
) -> None:
    """Log actionable service state transitions and user remediation hints."""
    logger = logging.getLogger("berkelium.engine.state")
    if state == "no_model":
        logger.warning(
            "Engine state=no_model: no .litertlm model found. "
            "Place a .litertlm file in %s or set LITERT_MODEL_PATH.",
            models_dir.resolve(),
        )
    elif state == "error":
        logger.error(
            "Engine state=error (model=%s): %s. "
            "Verify the .litertlm file or set LITERT_BACKEND=cpu and retry a request.",
            model_id or "-",
            error or "unknown error",
        )
    elif state == "ready":
        logger.info("Engine state=ready (model=%s)", model_id or "-")
    else:
        logger.info("Engine state=%s (model=%s)", state, model_id or "-")
