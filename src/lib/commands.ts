import { apiRequest, listenEvent } from "./api-client.ts"

export interface PrerequisiteStatus {
  uv_ok: boolean
  uv_version: string | null
  python_ok: boolean
  python_version: string | null
  litert_ok: boolean
  litert_version: string | null
  missing_tier: number | null
  all_satisfied: boolean
}

export type BootstrapTierState = "pending" | "running" | "done" | "failed"

export interface BootstrapEvent {
  tier: number
  state: BootstrapTierState
  line: string | null
}

export type BootstrapResult =
  | { status: "success" }
  | { status: "consent_required" }
  | { status: "already_running" }
  | {
      status: "failed"
      tier: number
      message: string
      log_tail: string[]
      manual_steps: string[]
    }

export type EngineLifecycleState =
  | "Stopped"
  | "Starting"
  | "Running"
  | "AttachedExternal"
  | "Error"

export type EngineOrigin = "none" | "managed" | "external"

export interface EngineStatus {
  state: EngineLifecycleState
  origin: EngineOrigin
  port: number
  error: string | null
}

export async function checkPrerequisites(): Promise<PrerequisiteStatus> {
  return apiRequest<PrerequisiteStatus>("/api/prereqs")
}

export async function bootstrapPrerequisites(
  uvInstallConsent: boolean,
  onEvent: (event: BootstrapEvent) => void
): Promise<BootstrapResult> {
  const unlisten = listenEvent<BootstrapEvent>("bootstrap-event", onEvent)
  try {
    return await apiRequest<BootstrapResult>("/api/prereqs/bootstrap", {
      method: "POST",
      body: JSON.stringify({ uv_install_consent: uvInstallConsent }),
    })
  } finally {
    unlisten()
  }
}

export async function ensureEngineRunning(): Promise<EngineStatus> {
  return apiRequest<EngineStatus>("/api/engine/ensure", { method: "POST" })
}

export async function getEngineStatus(): Promise<EngineStatus> {
  return apiRequest<EngineStatus>("/api/engine/status")
}

export async function restartManagedEngine(): Promise<EngineStatus> {
  return apiRequest<EngineStatus>("/api/engine/restart", { method: "POST" })
}

export interface TokenStatus {
  configured: boolean
  session_only: boolean
}

export async function getHfTokenStatus(): Promise<TokenStatus> {
  return apiRequest<TokenStatus>("/api/secrets/hf-token")
}

export async function setHfToken(token: string): Promise<TokenStatus> {
  return apiRequest<TokenStatus>("/api/secrets/hf-token", {
    method: "PUT",
    body: JSON.stringify({ token }),
  })
}

export async function clearHfToken(): Promise<TokenStatus> {
  return apiRequest<TokenStatus>("/api/secrets/hf-token", {
    method: "DELETE",
  })
}

export type ModelCapability = "chat" | "embedding" | "multimodal" | "unknown"
export type ModelSource = "cli" | "api" | "both"

export interface ModelInfo {
  id: string
  name: string
  size: string | null
  modified: string | null
  capability: ModelCapability
  backend: string | null
  source: ModelSource
}

export interface ModelListResult {
  models_dir: string | null
  models: ModelInfo[]
}

export type ModelJobKind = "pull" | "import"
export type ModelJobState =
  | "idle"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled"

export interface ModelJobStatus {
  job_id: string | null
  kind: ModelJobKind | null
  state: ModelJobState
  target: string | null
  progress_pct: number | null
  logs: string[]
  error: string | null
  auth_error: boolean
  started_at: string | null
  finished_at: string | null
}

export interface ModelProgressEvent {
  job_id: string
  kind: ModelJobKind
  progress_pct: number | null
  line: string
}

export interface CuratedModelPreset {
  id: string
  label: string
  modelFile?: string
  capability: Exclude<ModelCapability, "unknown">
  sizeHint: string
  description: string
  requiresHfToken: boolean
}

export const CURATED_MODEL_PRESETS: CuratedModelPreset[] = [
  {
    id: "litert-community/embeddinggemma-2-740m-litert-lm",
    label: "EmbeddingGemma 2 (740M)",
    capability: "embedding",
    sizeHint: "~485 MB",
    description: "Omnimodal vector embeddings for local RAG and semantic search.",
    requiresHfToken: false,
  },
  {
    id: "litert-community/gemma-4-E2B-it-litert-lm",
    label: "Gemma 4 E2B Instruct",
    modelFile: "gemma-4-E2B-it.litertlm",
    capability: "multimodal",
    sizeHint: "~2.58 GB",
    description: "Fast instruction-tuned on-device model with MTP decode.",
    requiresHfToken: false,
  },
  {
    id: "litert-community/gemma-4-E4B-it-litert-lm",
    label: "Gemma 4 E4B Instruct",
    modelFile: "gemma-4-E4B-it.litertlm",
    capability: "multimodal",
    sizeHint: "~3.65 GB",
    description: "Higher-capacity 128K context multimodal reasoning model.",
    requiresHfToken: false,
  },
]

export async function listModels(): Promise<ModelListResult> {
  return apiRequest<ModelListResult>("/api/models")
}

export async function listHfRepoFiles(repoId: string): Promise<string[]> {
  return apiRequest<string[]>("/api/models/hf-files", {
    method: "POST",
    body: JSON.stringify({ repo_id: repoId }),
  })
}

export async function pullModel(
  repoId: string,
  modelFile?: string,
  alias?: string
): Promise<ModelJobStatus> {
  return apiRequest<ModelJobStatus>("/api/models/pull", {
    method: "POST",
    body: JSON.stringify({
      repo_id: repoId,
      model_file: modelFile?.trim() ? modelFile.trim() : null,
      alias: alias?.trim() ? alias.trim() : null,
    }),
  })
}

export async function importModel(
  localPath: string,
  alias?: string
): Promise<ModelJobStatus> {
  return apiRequest<ModelJobStatus>("/api/models/import", {
    method: "POST",
    body: JSON.stringify({
      local_path: localPath,
      alias: alias?.trim() ? alias.trim() : null,
    }),
  })
}

export async function cancelModelJob(): Promise<ModelJobStatus> {
  return apiRequest<ModelJobStatus>("/api/models/job/cancel", {
    method: "POST",
  })
}

export async function getModelJobStatus(): Promise<ModelJobStatus> {
  return apiRequest<ModelJobStatus>("/api/models/job")
}

export async function removeModel(modelId: string): Promise<void> {
  return apiRequest<void>(`/api/models/${encodeURIComponent(modelId)}`, {
    method: "DELETE",
  })
}

export async function openModelFileDialog(): Promise<{ path: string | null }> {
  return apiRequest<{ path: string | null }>("/api/dialog/open-file", {
    method: "POST",
  })
}

export type LogLevel = "debug" | "info" | "warn" | "error"
export type LogSource = "serve" | "pull" | "import" | "cli"

export interface LogEntry {
  seq: number
  timestamp: string
  stream: "stdout" | "stderr" | string
  level: LogLevel
  source: LogSource
  line: string
}

export async function getLogs(): Promise<LogEntry[]> {
  return apiRequest<LogEntry[]>("/api/logs")
}

export async function clearLogs(): Promise<void> {
  return apiRequest<void>("/api/logs", { method: "DELETE" })
}

export type ProxyLifecycleState = "Stopped" | "Running" | "Error"

export interface ProxyStatus {
  state: ProxyLifecycleState
  port: number
  error: string | null
}

export async function getProxyStatus(): Promise<ProxyStatus> {
  return apiRequest<ProxyStatus>("/api/proxy/status")
}

export async function restartProxy(): Promise<ProxyStatus> {
  return apiRequest<ProxyStatus>("/api/proxy/restart", { method: "POST" })
}

export type DuckdbLifecycleState = "Uninitialized" | "Ready" | "Error"

export interface DuckdbStatus {
  state: DuckdbLifecycleState
  path: string | null
  error: string | null
}

export interface SystemSpecs {
  total_ram_bytes: number
  available_ram_bytes: number
  cpu_brand: string
  physical_cores: number
  logical_cores: number
  gpu_name: string | null
  gpu_vram_bytes: number | null
  npu_available: boolean
  npu_name: string | null
}

export interface BackendLimits {
  max_num_tokens: number
  max_output_tokens: number
}

export interface ConfigLimits {
  max_num_tokens: number
  max_output_tokens: number
  threads: number
  backends: string[]
  per_backend: Record<string, BackendLimits>
}

export interface AppSettings {
  proxy_port: number
  internal_serve_port: number
  backend: string
  max_num_tokens: number
  max_output_tokens: number
  threads: number
  mtp_enabled: boolean
  hf_token_configured: boolean
}

export interface ClampedField {
  field: string
  previous: string
  clamped_to: string
  reason: string
}

export interface LoadSettingsResult {
  settings: AppSettings
  clamped: ClampedField[]
  corrupt_recovered: boolean
}

export interface SaveSettingsResult {
  settings: AppSettings
  restart_required: boolean
}

export type ExternalKillOutcome =
  | { outcome: "killed"; pid: number; old_port: number }
  | { outcome: "not_running" }
  | { outcome: "failed"; reason: string }

export interface ApplyPortChangesResult {
  settings: AppSettings
  proxy_status: ProxyStatus
  engine_status: EngineStatus
  external_kill: ExternalKillOutcome | null
}

export async function getSystemSpecs(refresh = false): Promise<SystemSpecs> {
  return apiRequest<SystemSpecs>(
    `/api/system/specs?refresh=${refresh ? "true" : "false"}`
  )
}

export async function getConfigLimits(): Promise<ConfigLimits> {
  return apiRequest<ConfigLimits>("/api/system/limits")
}

export interface RuntimeMetrics {
  timestamp: string
  engine: EngineStatus
  proxy: ProxyStatus
  duckdb: DuckdbStatus
  active_model: string | null
  system_cpu_pct: number
  system_ram_used_bytes: number
  system_ram_total_bytes: number
  process_cpu_pct: number | null
  process_ram_bytes: number | null
  gpu_util_pct: number | null
  gpu_vram_used_bytes: number | null
  gpu_vram_total_bytes: number | null
  npu_active: boolean | null
}

export async function getRuntimeMetrics(): Promise<RuntimeMetrics> {
  return apiRequest<RuntimeMetrics>("/api/system/metrics")
}

export async function getSettings(): Promise<LoadSettingsResult> {
  return apiRequest<LoadSettingsResult>("/api/settings")
}

export async function saveSettings(
  settings: AppSettings
): Promise<SaveSettingsResult> {
  return apiRequest<SaveSettingsResult>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(settings),
  })
}

export async function checkPortAvailable(
  field: "proxy_port" | "internal_serve_port",
  port: number
): Promise<boolean> {
  const params = new URLSearchParams({ field, port: String(port) })
  return apiRequest<boolean>(
    `/api/settings/port-available?${params.toString()}`
  )
}

export async function applyPortChanges(
  settings: AppSettings
): Promise<ApplyPortChangesResult> {
  return apiRequest<ApplyPortChangesResult>("/api/settings/apply-ports", {
    method: "POST",
    body: JSON.stringify(settings),
  })
}

export interface AnalyticsFilters {
  start_date: string | null
  end_date: string | null
  model: string | null
  endpoint: string | null
}

export interface AnalyticsTotals {
  requests: number
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  avg_latency_ms: number
  error_rate: number
}

export interface AnalyticsBucket {
  bucket_start: string
  requests: number
  prompt_tokens: number
  completion_tokens: number
  avg_latency_ms: number
}

export interface LatencyPercentiles {
  p50_ms: number
  p95_ms: number
}

export interface LatencyHistogramBucket {
  label: string
  min_ms: number
  max_ms: number | null
  count: number
}

export interface RequestTelemetry {
  id: string
  timestamp: string
  endpoint: string
  model: string | null
  status_code: number
  latency_ms: number
  ttft_ms: number | null
  prompt_tokens: number
  completion_tokens: number
  total_tokens: number
  is_streaming: boolean
  client_type: string
  error_message: string | null
}

export interface AnalyticsResult {
  totals: AnalyticsTotals
  buckets: AnalyticsBucket[]
  rows: RequestTelemetry[]
  total_rows: number
  latency_percentiles: LatencyPercentiles
  latency_histogram: LatencyHistogramBucket[]
  available_models: string[]
  available_endpoints: string[]
}

export async function getAnalytics(
  filters: AnalyticsFilters,
  page: number,
  pageSize: number
): Promise<AnalyticsResult> {
  return apiRequest<AnalyticsResult>("/api/analytics/query", {
    method: "POST",
    body: JSON.stringify({
      filters,
      page,
      page_size: pageSize,
    }),
  })
}
