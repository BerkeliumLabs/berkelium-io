import { useCallback, useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"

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
  proxy_status: { state: string; port: number; error: string | null }
  engine_status: { state: string; origin: string; port: number; error: string | null }
  external_kill: ExternalKillOutcome | null
}

export interface TokenStatus {
  configured: boolean
  session_only: boolean
}

export function useSettings() {
  const [specs, setSpecs] = useState<SystemSpecs | null>(null)
  const [limits, setLimits] = useState<ConfigLimits | null>(null)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [clampedNotices, setClampedNotices] = useState<ClampedField[]>([])
  const [corruptRecovered, setCorruptRecovered] = useState(false)
  const [tokenStatus, setTokenStatus] = useState<TokenStatus>({
    configured: false,
    session_only: false,
  })

  const [loadingSpecs, setLoadingSpecs] = useState(true)
  const [specsError, setSpecsError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [restartRequired, setRestartRequired] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [engineOrigin, setEngineOrigin] = useState<string>("none")
  const [externalKillNotice, setExternalKillNotice] =
    useState<ExternalKillOutcome | null>(null)

  const loadAll = useCallback(async (refresh = false) => {
    setLoadingSpecs(true)
    setSpecsError(null)
    try {
      const nextSpecs = await invoke<SystemSpecs>("get_system_specs", {
        refresh,
      })
      const [nextLimits, loaded, tok, eng] = await Promise.all([
        invoke<ConfigLimits>("get_config_limits"),
        invoke<LoadSettingsResult>("get_settings"),
        invoke<TokenStatus>("get_hf_token_status"),
        invoke<{ origin: string }>("get_engine_status").catch(() => ({
          origin: "none",
        })),
      ])
      setSpecs(nextSpecs)
      setLimits(nextLimits)
      setSettings(loaded.settings)
      setClampedNotices(loaded.clamped)
      setCorruptRecovered(loaded.corrupt_recovered)
      setTokenStatus(tok)
      setEngineOrigin(eng.origin)
      if (refresh) {
        setStatusMessage("Hardware specifications refreshed.")
      }
    } catch (err) {
      setSpecsError(
        err instanceof Error ? err.message : "Failed to read hardware specs."
      )
    } finally {
      setLoadingSpecs(false)
    }
  }, [])

  useEffect(() => {
    void loadAll(false)
  }, [loadAll])

  const saveSettings = useCallback(
    async (next: AppSettings) => {
      setSaving(true)
      setSaveError(null)
      try {
        const res = await invoke<SaveSettingsResult>("save_settings", {
          settings: next,
        })
        setSettings(res.settings)
        setClampedNotices([])
        setCorruptRecovered(false)
        setRestartRequired(res.restart_required)
        setStatusMessage(
          res.restart_required
            ? "Settings saved. Restart the engine to apply changes."
            : "Settings saved."
        )
      } catch (err) {
        setSaveError(
          typeof err === "string"
            ? err
            : err instanceof Error
              ? err.message
              : "Failed to save settings."
        )
      } finally {
        setSaving(false)
      }
    },
    []
  )

  const checkPortAvailable = useCallback(
    async (field: "proxy_port" | "internal_serve_port", port: number) => {
      try {
        return await invoke<boolean>("check_port_available", { field, port })
      } catch {
        return true
      }
    },
    []
  )

  const applyPortChanges = useCallback(async (next: AppSettings) => {
    setSaving(true)
    setSaveError(null)
    setExternalKillNotice(null)
    try {
      const res = await invoke<ApplyPortChangesResult>("apply_port_changes", {
        settings: next,
      })
      setSettings(res.settings)
      setClampedNotices([])
      setCorruptRecovered(false)
      setEngineOrigin(res.engine_status.origin)
      setExternalKillNotice(res.external_kill)
      setRestartRequired(false)
      setStatusMessage("Port configuration saved and applied.")
      return res
    } catch (err) {
      const msg =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Failed to apply port changes."
      setSaveError(msg)
      throw new Error(msg)
    } finally {
      setSaving(false)
    }
  }, [])

  const restartEngine = useCallback(async () => {
    setRestarting(true)
    setSaveError(null)
    try {
      await invoke("restart_managed_engine")
      setRestartRequired(false)
      setStatusMessage("LiteRT-LM engine restarted with updated configuration.")
    } catch (err) {
      setSaveError(
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Failed to restart LiteRT-LM engine."
      )
    } finally {
      setRestarting(false)
    }
  }, [])

  const saveToken = useCallback(async (token: string) => {
    const status = await invoke<TokenStatus>("set_hf_token", { token })
    setTokenStatus(status)
    setSettings((prev) =>
      prev ? { ...prev, hf_token_configured: status.configured } : prev
    )
    setStatusMessage(
      status.session_only
        ? "Hugging Face token saved for this session only (OS keyring unavailable)."
        : "Hugging Face token saved to OS credential store."
    )
    return status
  }, [])

  const clearToken = useCallback(async () => {
    const status = await invoke<TokenStatus>("clear_hf_token")
    setTokenStatus(status)
    setSettings((prev) =>
      prev ? { ...prev, hf_token_configured: false } : prev
    )
    setStatusMessage("Hugging Face token cleared.")
    return status
  }, [])

  return {
    specs,
    limits,
    settings,
    clampedNotices,
    corruptRecovered,
    tokenStatus,
    loadingSpecs,
    specsError,
    saving,
    saveError,
    restartRequired,
    restarting,
    statusMessage,
    engineOrigin,
    externalKillNotice,
    refreshSpecs: () => void loadAll(true),
    saveSettings,
    applyPortChanges,
    checkPortAvailable,
    restartEngine,
    saveToken,
    clearToken,
  }
}
