export interface AnalyticsRange {
  start: string;
  end: string;
  granularity: "hour" | "day";
}

export interface AnalyticsSummary {
  total_requests: number;
  success_count: number;
  error_count: number;
  success_rate: number;
  failure_rate: number;
  prompt_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  avg_ttft_ms: number | null;
  avg_tokens_per_sec: number;
}

export interface TimeSeriesBucket {
  bucket: string;
  total_requests: number;
  success_count: number;
  error_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  avg_latency_ms: number;
}

export interface TopModelSummary {
  model_id: string;
  total_requests: number;
  success_rate: number;
  failure_rate: number;
  total_tokens: number;
  avg_latency_ms: number;
}

export interface OverviewAnalyticsResponse {
  range: AnalyticsRange;
  summary: AnalyticsSummary;
  timeseries: TimeSeriesBucket[];
  top_models: TopModelSummary[];
}

export interface ModelAnalyticsRow {
  model_id: string;
  total_requests: number;
  success_count: number;
  error_count: number;
  success_rate: number;
  failure_rate: number;
  prompt_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  avg_ttft_ms: number | null;
  avg_tokens_per_sec: number;
}

export interface ModelsAnalyticsResponse {
  range: AnalyticsRange;
  models: ModelAnalyticsRow[];
  timeseries: TimeSeriesBucket[];
}

export interface ApiKeyAnalyticsRow {
  api_key_id: string | null;
  api_key_name?: string | null;
  api_key_prefix?: string | null;
  tenant_id: string | null;
  tenant_name?: string | null;
  total_requests: number;
  success_count: number;
  error_count: number;
  success_rate: number;
  failure_rate: number;
  total_tokens: number;
  avg_latency_ms: number;
  last_used_at: string | null;
}

export interface InferenceEventItem {
  event_id: string;
  timestamp: string;
  model_id: string;
  status: "success" | "error";
  http_status: number;
  error_type: string | null;
  stream: boolean;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  latency_ms: number;
  ttft_ms: number | null;
  tokens_per_sec: number;
  tenant_id: string | null;
  tenant_name?: string | null;
  api_key_id: string | null;
  api_key_name?: string | null;
  auth_method: string;
}

export interface PaginatedInferenceEvents {
  items: InferenceEventItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface TenantsAnalyticsResponse {
  range: AnalyticsRange;
  summary: AnalyticsSummary;
  timeseries: TimeSeriesBucket[];
  api_keys: ApiKeyAnalyticsRow[];
  recent_requests: PaginatedInferenceEvents;
}
