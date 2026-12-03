import { useCallback, useEffect, useState } from "react"
import {
  applyPortChanges as apiApplyPortChanges,
  checkPortAvailable as apiCheckPortAvailable,
  clearHfToken,
  getConfigLimits,
  getEngineStatus,
  getHfTokenStatus,
  getSettings,
  getSystemSpecs,
  restartManagedEngine,
  saveSettings as apiSaveSettings,
  setHfToken,
  type AppSettings,
  type ApplyPortChangesResult,
  type BackendLimits,
  type ClampedField,
  type ConfigLimits,
  type ExternalKillOutcome,
  type LoadSettingsResult,
  type SaveSettingsResult,
  type SystemSpecs,
  type TokenStatus,
} from "@/lib/commands"

export type {
  AppSettings,
  ApplyPortChangesResult,
  BackendLimits,
  ClampedField,
  ConfigLimits,
  ExternalKillOutcome,
  LoadSettingsResult,
  SaveSettingsResult,
  SystemSpecs,
  TokenStatus,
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
      const nextSpecs = await getSystemSpecs(refresh)
      const [nextLimits, loaded, tok, eng] = await Promise.all([
        getConfigLimits(),
        getSettings(),
        getHfTokenStatus(),
        getEngineStatus().catch(() => ({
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
        const res = await apiSaveSettings(next)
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
        return await apiCheckPortAvailable(field, port)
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
      const res = await apiApplyPortChanges(next)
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
      await restartManagedEngine()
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
    const status = await setHfToken(token)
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
    const status = await clearHfToken()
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
