import { Channel, invoke } from "@tauri-apps/api/core"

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
  return invoke<PrerequisiteStatus>("check_prerequisites")
}

export async function bootstrapPrerequisites(
  uvInstallConsent: boolean,
  onEvent: (event: BootstrapEvent) => void
): Promise<BootstrapResult> {
  const channel = new Channel<BootstrapEvent>()
  channel.onmessage = onEvent
  return invoke<BootstrapResult>("bootstrap_prerequisites", {
    uvInstallConsent,
    onEvent: channel,
  })
}

export async function ensureEngineRunning(): Promise<EngineStatus> {
  return invoke<EngineStatus>("ensure_engine_running")
}

export async function getEngineStatus(): Promise<EngineStatus> {
  return invoke<EngineStatus>("get_engine_status")
}

export interface TokenStatus {
  configured: boolean
  session_only: boolean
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
  return invoke<ModelListResult>("list_models")
}

export async function listHfRepoFiles(repoId: string): Promise<string[]> {
  return invoke<string[]>("list_hf_repo_files", { repoId })
}

export async function pullModel(
  repoId: string,
  modelFile?: string,
  alias?: string
): Promise<ModelJobStatus> {
  return invoke<ModelJobStatus>("pull_model", {
    repoId,
    modelFile: modelFile?.trim() ? modelFile.trim() : null,
    alias: alias?.trim() ? alias.trim() : null,
  })
}

export async function importModel(
  localPath: string,
  alias?: string
): Promise<ModelJobStatus> {
  return invoke<ModelJobStatus>("import_model", {
    localPath,
    alias: alias?.trim() ? alias.trim() : null,
  })
}

export async function cancelModelJob(): Promise<ModelJobStatus> {
  return invoke<ModelJobStatus>("cancel_model_job")
}

export async function getModelJobStatus(): Promise<ModelJobStatus> {
  return invoke<ModelJobStatus>("get_model_job_status")
}

export async function removeModel(modelId: string): Promise<void> {
  return invoke<void>("remove_model", { modelId })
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
  return invoke<LogEntry[]>("get_logs")
}

export async function clearLogs(): Promise<void> {
  return invoke<void>("clear_logs")
}

export async function exportLogs(path: string, content: string): Promise<void> {
  return invoke<void>("export_logs", { path, content })
}

export type ProxyLifecycleState = "Stopped" | "Running" | "Error"

export interface ProxyStatus {
  state: ProxyLifecycleState
  port: number
  error: string | null
}

export type DuckdbLifecycleState = "Uninitialized" | "Ready" | "Error"

export interface DuckdbStatus {
  state: DuckdbLifecycleState
  path: string | null
  error: string | null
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
  return invoke<RuntimeMetrics>("get_runtime_metrics")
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
  return invoke<AnalyticsResult>("get_analytics", {
    filters,
    page,
    pageSize,
  })
}
