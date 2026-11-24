"""FastAPI analytics query endpoints backed by DuckDB."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from backend.app.core.auth import AnalyticsPrincipal, get_analytics_principal
from backend.app.schemas.analytics import (
    ModelsAnalyticsResponse,
    OverviewAnalyticsResponse,
    TenantsAnalyticsResponse,
)
from backend.app.services.analytics_store import AnalyticsStore

router = APIRouter(prefix="/v1/analytics", tags=["analytics"])


def _resolve_window(
    start: datetime | None,
    end: datetime | None,
) -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    resolved_end = end.astimezone(timezone.utc) if end else now
    resolved_start = start.astimezone(timezone.utc) if start else (resolved_end - timedelta(days=7))
    if resolved_start > resolved_end:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="'start' must be earlier than or equal to 'end'.",
        )
    return resolved_start, resolved_end


def _get_store(request: Request) -> AnalyticsStore:
    store: AnalyticsStore | None = getattr(request.app.state, "analytics_store", None)
    if store is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Analytics store is not initialized.",
        )
    return store


@router.get("/overview", response_model=OverviewAnalyticsResponse)
async def get_analytics_overview(
    request: Request,
    start: datetime | None = Query(default=None),  # noqa: B008
    end: datetime | None = Query(default=None),  # noqa: B008
    principal: AnalyticsPrincipal = Depends(get_analytics_principal),  # noqa: B008
) -> OverviewAnalyticsResponse:
    """Return overall usage, performance, and top-model summary."""
    s_utc, e_utc = _resolve_window(start, end)
    store = _get_store(request)
    return await asyncio.to_thread(
        store.query_overview_sync,
        s_utc,
        e_utc,
        allowed_tenant_ids=principal.allowed_tenant_ids,
        fallback_user_id=principal.user_id if principal.allowed_tenant_ids is not None else None,
    )


@router.get("/models", response_model=ModelsAnalyticsResponse)
async def get_models_analytics(
    request: Request,
    start: datetime | None = Query(default=None),  # noqa: B008
    end: datetime | None = Query(default=None),  # noqa: B008
    model_id: str | None = Query(default=None),
    principal: AnalyticsPrincipal = Depends(get_analytics_principal),  # noqa: B008
) -> ModelsAnalyticsResponse:
    """Return per-model breakdown and optional isolated model time-series."""
    s_utc, e_utc = _resolve_window(start, end)
    store = _get_store(request)
    return await asyncio.to_thread(
        store.query_models_sync,
        s_utc,
        e_utc,
        model_id=model_id,
        allowed_tenant_ids=principal.allowed_tenant_ids,
        fallback_user_id=principal.user_id if principal.allowed_tenant_ids is not None else None,
    )


@router.get("/tenants", response_model=TenantsAnalyticsResponse)
async def get_tenants_analytics(
    request: Request,
    start: datetime | None = Query(default=None),  # noqa: B008
    end: datetime | None = Query(default=None),  # noqa: B008
    tenant_id: str | None = Query(default=None),
    api_key_id: str | None = Query(default=None),
    limit: int = Query(default=25, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    principal: AnalyticsPrincipal = Depends(get_analytics_principal),  # noqa: B008
) -> TenantsAnalyticsResponse:
    """Return per-tenant and per-API-key breakdown plus paginated request logs."""
    s_utc, e_utc = _resolve_window(start, end)
    if (
        tenant_id
        and principal.allowed_tenant_ids is not None
        and tenant_id not in principal.allowed_tenant_ids
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to analytics for the requested tenant.",
        )

    store = _get_store(request)
    return await asyncio.to_thread(
        store.query_tenants_sync,
        s_utc,
        e_utc,
        tenant_id=tenant_id,
        api_key_id=api_key_id,
        allowed_tenant_ids=principal.allowed_tenant_ids,
        fallback_user_id=principal.user_id if principal.allowed_tenant_ids is not None else None,
        limit=limit,
        offset=offset,
    )
