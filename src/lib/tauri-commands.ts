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
