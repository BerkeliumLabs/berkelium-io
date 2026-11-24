"""Uvicorn entrypoint for the Berkelium OpenAI-compatible LiteRT-LM backend."""

from __future__ import annotations

import logging
import socket
import sys

import uvicorn

from backend.app.config import get_settings
from backend.app.core.logging import configure_logging
from backend.app.factory import create_app

settings = get_settings()
app = create_app(settings=settings)


def _check_port_available(host: str, port: int) -> None:
    """Fail fast with a clear log message if ``port`` is already bound."""
    bind_host = "127.0.0.1" if host == "0.0.0.0" else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        try:
            sock.bind((bind_host, port))
        except OSError as exc:
            logger = logging.getLogger("berkelium.startup")
            logger.critical(
                "Port %d on %s is already in use (%s). Set PORT=<other_port> and retry.",
                port,
                host,
                exc,
            )
            sys.exit(1)


if __name__ == "__main__":
    configure_logging(settings)
    _check_port_available(settings.host, settings.port)
    uvicorn.run(
        "backend.main:app" if settings.reload else app,
        host=settings.host,
        port=settings.port,
        reload=settings.reload,
        log_config=None,
    )
