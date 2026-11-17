"""OpenAI-compatible error types, FastAPI handlers, and LiteRT-LM error mapping."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("berkelium.errors")


class OpenAIError(Exception):
    """Domain exception formatted as an OpenAI API error envelope."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int = 400,
        error_type: str = "invalid_request_error",
        param: str | None = None,
        code: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_type = error_type
        self.param = param
        self.code = code
        self.headers = headers or {}

    def to_dict(self) -> dict[str, Any]:
        """Return the OpenAI ``{"error": ...}`` response payload."""
        return {
            "error": {
                "message": self.message,
                "type": self.error_type,
                "param": self.param,
                "code": self.code,
            }
        }


def map_engine_error(exc: Exception) -> OpenAIError:
    """Translate a LiteRT-LM or runtime exception into an OpenAIError."""
    if isinstance(exc, OpenAIError):
        return exc
    msg = str(exc) or exc.__class__.__name__
    lowered = msg.lower()
    if any(tok in lowered for tok in ("context", "max_num_tokens", "token limit", "overflow")):
        return OpenAIError(
            f"Prompt exceeds model context length: {msg}",
            status_code=400,
            error_type="invalid_request_error",
            code="context_length_exceeded",
        )
    if any(tok in lowered for tok in ("out of memory", "oom", "alloc")):
        return OpenAIError(
            f"Inference engine ran out of memory: {msg}",
            status_code=503,
            error_type="server_error",
            code="engine_oom",
        )
    return OpenAIError(
        f"Inference engine error: {msg}",
        status_code=500,
        error_type="server_error",
        code="engine_error",
    )


def register_exception_handlers(app: FastAPI) -> None:
    """Register OpenAI-compatible exception handlers on the FastAPI app."""

    @app.exception_handler(OpenAIError)
    async def _openai_error_handler(_request: Request, exc: OpenAIError) -> JSONResponse:
        if exc.status_code >= 500:
            logger.error("OpenAIError %d (%s): %s", exc.status_code, exc.code, exc.message)
        else:
            logger.warning("OpenAIError %d (%s): %s", exc.status_code, exc.code, exc.message)
        return JSONResponse(
            status_code=exc.status_code,
            content=exc.to_dict(),
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def _validation_error_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = exc.errors()
        first = errors[0] if errors else {}
        loc = [str(part) for part in first.get("loc", ()) if part != "body"]
        param = ".".join(loc) if loc else None
        msg = first.get("msg", "Invalid request payload")
        if param:
            msg = f"Invalid '{param}': {msg}"
        logger.warning("RequestValidationError param=%s msg=%s", param, msg)
        err = OpenAIError(
            msg,
            status_code=400,
            error_type="invalid_request_error",
            param=param,
            code="invalid_request",
        )
        return JSONResponse(status_code=400, content=err.to_dict())

    @app.exception_handler(HTTPException)
    async def _http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
        error_type = "invalid_request_error" if exc.status_code < 500 else "server_error"
        code = "not_found" if exc.status_code == 404 else None
        err = OpenAIError(
            str(exc.detail),
            status_code=exc.status_code,
            error_type=error_type,
            code=code,
            headers=dict(exc.headers) if exc.headers else None,
        )
        return JSONResponse(status_code=exc.status_code, content=err.to_dict(), headers=err.headers)

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled server exception: %s", exc)
        err = OpenAIError(
            "An internal server error occurred. Check server logs with X-Request-ID.",
            status_code=500,
            error_type="server_error",
            code="internal_error",
        )
        return JSONResponse(status_code=500, content=err.to_dict())
