"""Pydantic schemas for model inferencing usage analytics."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class InferenceEventRecord(BaseModel):
    """Telemetry record persisted to DuckDB for each chat completion request."""

    event_id: str
    timestamp: datetime
    model_id: str
    status: Literal["success", "error"]
    http_status: int
    error_type: str | None = None
    stream: bool
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    total_tokens: int = 0
    latency_ms: float = 0.0
    ttft_ms: float | None = None
    tokens_per_sec: float = 0.0
    user_id: str | None = None
    tenant_id: str | None = None
    api_key_id: str | None = None
    auth_method: Literal["jwt", "api_key", "anonymous"] = "anonymous"


class AnalyticsRange(BaseModel):
    """Resolved time window and bucket granularity."""

    start: datetime
    end: datetime
    granularity: Literal["hour", "day"]


class AnalyticsSummary(BaseModel):
    """Aggregated usage and performance KPIs."""

    total_requests: int = 0
    success_count: int = 0
    error_count: int = 0
    success_rate: float = 0.0
    failure_rate: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    total_tokens: int = 0
    avg_latency_ms: float = 0.0
    p95_latency_ms: float = 0.0
    avg_ttft_ms: float | None = None
    avg_tokens_per_sec: float = 0.0


class TimeSeriesBucket(BaseModel):
    """Time-bucketed usage and latency slice."""

    bucket: datetime
    total_requests: int = 0
    success_count: int = 0
    error_count: int = 0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    avg_latency_ms: float = 0.0


class TopModelSummary(BaseModel):
    """Compact model summary for Dashboard overview."""

    model_id: str
    total_requests: int = 0
    success_rate: float = 0.0
    failure_rate: float = 0.0
    total_tokens: int = 0
    avg_latency_ms: float = 0.0


class OverviewAnalyticsResponse(BaseModel):
    """Response payload for ``GET /v1/analytics/overview``."""

    range: AnalyticsRange
    summary: AnalyticsSummary
    timeseries: list[TimeSeriesBucket] = Field(default_factory=list)
    top_models: list[TopModelSummary] = Field(default_factory=list)


class ModelAnalyticsRow(BaseModel):
    """Detailed per-model usage and performance row."""

    model_id: str
    total_requests: int = 0
    success_count: int = 0
    error_count: int = 0
    success_rate: float = 0.0
    failure_rate: float = 0.0
    prompt_tokens: int = 0
    completion_tokens: int = 0
    reasoning_tokens: int = 0
    total_tokens: int = 0
    avg_latency_ms: float = 0.0
    p95_latency_ms: float = 0.0
    avg_ttft_ms: float | None = None
    avg_tokens_per_sec: float = 0.0


class ModelsAnalyticsResponse(BaseModel):
    """Response payload for ``GET /v1/analytics/models``."""

    range: AnalyticsRange
    models: list[ModelAnalyticsRow] = Field(default_factory=list)
    timeseries: list[TimeSeriesBucket] = Field(default_factory=list)


class ApiKeyAnalyticsRow(BaseModel):
    """Per-API-key usage and performance row."""

    api_key_id: str | None = None
    tenant_id: str | None = None
    total_requests: int = 0
    success_count: int = 0
    error_count: int = 0
    success_rate: float = 0.0
    failure_rate: float = 0.0
    total_tokens: int = 0
    avg_latency_ms: float = 0.0
    last_used_at: datetime | None = None


class InferenceEventItem(BaseModel):
    """Recent request log item."""

    event_id: str
    timestamp: datetime
    model_id: str
    status: Literal["success", "error"]
    http_status: int
    error_type: str | None = None
    stream: bool
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    latency_ms: float = 0.0
    ttft_ms: float | None = None
    tokens_per_sec: float = 0.0
    tenant_id: str | None = None
    api_key_id: str | None = None
    auth_method: str


class PaginatedInferenceEvents(BaseModel):
    """Paginated list of recent inference events."""

    items: list[InferenceEventItem] = Field(default_factory=list)
    total: int = 0
    limit: int = 25
    offset: int = 0


class TenantsAnalyticsResponse(BaseModel):
    """Response payload for ``GET /v1/analytics/tenants``."""

    range: AnalyticsRange
    summary: AnalyticsSummary
    timeseries: list[TimeSeriesBucket] = Field(default_factory=list)
    api_keys: list[ApiKeyAnalyticsRow] = Field(default_factory=list)
    recent_requests: PaginatedInferenceEvents
