"""Shared telemetry and caller-extraction helpers for inference endpoints."""

from __future__ import annotations

from typing import Literal

from fastapi import Request

from backend.app.core.auth import AuthenticatedUser
from backend.app.schemas.analytics import InferenceEventRecord
from backend.app.services.analytics_store import AnalyticsStore


def enqueue_telemetry(request: Request, event: InferenceEventRecord) -> None:
    """Enqueue an inference telemetry event if the analytics store is initialized."""
    store: AnalyticsStore | None = getattr(request.app.state, "analytics_store", None)
    if store is not None:
        store.enqueue_event(event)


def caller_fields(
    user: AuthenticatedUser | None,
) -> tuple[str | None, str | None, str | None, Literal["jwt", "api_key", "anonymous"]]:
    """Extract caller identity and auth method for telemetry records."""
    if user is None:
        return None, None, None, "anonymous"
    method: Literal["jwt", "api_key", "anonymous"] = (
        "api_key" if user.auth_method == "api_key" else "jwt"
    )
    return user.id, user.tenant_id, user.api_key_id, method
