import { useCallback, useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import {
  bootstrapPrerequisites,
  checkPrerequisites,
  ensureEngineRunning,
  type BootstrapEvent,
  type BootstrapTierState,
  type EngineStatus,
  type PrerequisiteStatus,
} from "@/lib/tauri-commands"

export type BootstrapPhase =
  | "checking"
  | "consent_required"
  | "installing"
  | "failed"
  | "unlocked"

export interface TierProgress {
  tier: 1 | 2 | 3
  title: string
  detail: string
  state: BootstrapTierState
  version: string | null
}

export interface BootstrapFailure {
  tier: number
  message: string
  logTail: string[]
  manualSteps: string[]
}

const MAX_LOG_LINES = 500

const INITIAL_TIERS: TierProgress[] = [
  {
    tier: 1,
    title: "uv runtime manager",
    detail: "Manages isolated Python and CLI tool environments",
    state: "pending",
    version: null,
  },
  {
    tier: 2,
    title: "Python 3.10+",
    detail: "Isolated Python runtime required by LiteRT-LM",
    state: "pending",
    version: null,
  },
  {
    tier: 3,
    title: "litert-lm CLI",
    detail: "Local inference engine and model registry tools",
    state: "pending",
    version: null,
  },
]

function tiersFromStatus(status: PrerequisiteStatus): TierProgress[] {
  return INITIAL_TIERS.map((tier) => {
    if (tier.tier === 1) {
      return {
        ...tier,
        state: status.uv_ok ? "done" : "pending",
        version: status.uv_version,
      }
    }
    if (tier.tier === 2) {
      return {
        ...tier,
        state: status.python_ok ? "done" : "pending",
        version: status.python_version,
      }
    }
    return {
      ...tier,
      state: status.litert_ok ? "done" : "pending",
      version: status.litert_version,
    }
  })
}

function defaultManualUvSteps(): string[] {
  const isWin =
    typeof navigator !== "undefined" &&
    navigator.userAgent.toLowerCase().includes("windows")
  return isWin
    ? [
        "Open PowerShell and install uv:",
        "irm https://astral.sh/uv/install.ps1 | iex",
        "Ensure %USERPROFILE%\\.local\\bin is accessible, then click Re-check.",
      ]
    : [
        "Open your terminal and install uv:",
        "curl -LsSf https://astral.sh/uv/install.sh | sh",
        "Ensure ~/.local/bin is in your PATH, then click Re-check.",
      ]
}

export function usePrerequisites() {
  const [phase, setPhase] = useState<BootstrapPhase>("checking")
  const [status, setStatus] = useState<PrerequisiteStatus | null>(null)
  const [tiers, setTiers] = useState<TierProgress[]>(INITIAL_TIERS)
  const [logs, setLogs] = useState<string[]>([])
  const [failure, setFailure] = useState<BootstrapFailure | null>(null)
  const [consentDialogOpen, setConsentDialogOpen] = useState(false)
  const [engineStatus, setEngineStatus] = useState<EngineStatus | null>(null)
  const consentGivenRef = useRef(false)
  const initializedRef = useRef(false)

  const appendLog = useCallback((line: string) => {
    setLogs((prev) => {
      const next = [...prev, line]
      return next.length > MAX_LOG_LINES
        ? next.slice(next.length - MAX_LOG_LINES)
        : next
    })
  }, [])

  const startEngine = useCallback(async () => {
    let configuredPort = 19379
    try {
      const loaded = await invoke<{ settings: { internal_serve_port: number } }>(
        "get_settings"
      )
      configuredPort = loaded.settings.internal_serve_port
    } catch {
      // Keep default if settings cannot be read yet
    }

    setEngineStatus((prev) => ({
      state: "Starting",
      origin: "none",
      port: prev?.port ?? configuredPort,
      error: null,
    }))
    try {
      const next = await ensureEngineRunning()
      setEngineStatus(next)
    } catch (err) {
      setEngineStatus({
        state: "Error",
        origin: "none",
        port: configuredPort,
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }, [])

  const runBootstrap = useCallback(
    async (uvInstallConsent: boolean) => {
      setPhase("installing")
      setFailure(null)

      const handleEvent = (event: BootstrapEvent) => {
        setTiers((prev) =>
          prev.map((item) =>
            item.tier === event.tier ? { ...item, state: event.state } : item
          )
        )
        if (event.line) {
          appendLog(event.line)
        }
      }

      try {
        const result = await bootstrapPrerequisites(
          uvInstallConsent,
          handleEvent
        )

        if (result.status === "success") {
          const fresh = await checkPrerequisites()
          setStatus(fresh)
          setTiers(tiersFromStatus(fresh))
          if (fresh.all_satisfied) {
            setPhase("unlocked")
            void startEngine()
          } else {
            setPhase("failed")
            setFailure({
              tier: fresh.missing_tier ?? 3,
              message: "Prerequisites remain incomplete after installation.",
              logTail: [],
              manualSteps: [],
            })
          }
          return
        }

        if (result.status === "consent_required") {
          setPhase("consent_required")
          setConsentDialogOpen(true)
          return
        }

        if (result.status === "already_running") {
          return
        }

        setPhase("failed")
        setFailure({
          tier: result.tier,
          message: result.message,
          logTail: result.log_tail,
          manualSteps: result.manual_steps,
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        appendLog(message)
        setPhase("failed")
        setFailure({
          tier: status?.missing_tier ?? 1,
          message,
          logTail: [message],
          manualSteps: [],
        })
      }
    },
    [appendLog, startEngine, status?.missing_tier]
  )

  const checkAndGate = useCallback(async () => {
    setPhase("checking")
    setFailure(null)
    try {
      const next = await checkPrerequisites()
      setStatus(next)
      setTiers(tiersFromStatus(next))

      if (next.all_satisfied) {
        setPhase("unlocked")
        void startEngine()
        return
      }

      if (!next.uv_ok && !consentGivenRef.current) {
        setPhase("consent_required")
        setConsentDialogOpen(true)
        return
      }

      await runBootstrap(consentGivenRef.current)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setPhase("failed")
      setFailure({
        tier: 1,
        message: `Failed to check prerequisites: ${message}`,
        logTail: [message],
        manualSteps: [],
      })
    }
  }, [runBootstrap, startEngine])

  useEffect(() => {
    if (initializedRef.current) return
    initializedRef.current = true
    void checkAndGate()
  }, [checkAndGate])

  const approveUvConsent = useCallback(() => {
    consentGivenRef.current = true
    setConsentDialogOpen(false)
    void runBootstrap(true)
  }, [runBootstrap])

  const declineUvConsent = useCallback(() => {
    setConsentDialogOpen(false)
    setPhase("failed")
    setFailure({
      tier: 1,
      message:
        "Automatic installation of uv requires your approval to run the remote installer.",
      logTail: [],
      manualSteps: defaultManualUvSteps(),
    })
  }, [])

  const retryFailedTier = useCallback(() => {
    if (failure?.tier === 1 && !status?.uv_ok && !consentGivenRef.current) {
      setPhase("consent_required")
      setConsentDialogOpen(true)
      return
    }
    void runBootstrap(consentGivenRef.current)
  }, [failure?.tier, runBootstrap, status?.uv_ok])

  return {
    phase,
    status,
    tiers,
    logs,
    failure,
    consentDialogOpen,
    engineStatus,
    approveUvConsent,
    declineUvConsent,
    retryFailedTier,
    recheckPrerequisites: checkAndGate,
    retryEngine: startEngine,
  }
}
