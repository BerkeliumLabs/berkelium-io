import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { listen } from "@tauri-apps/api/event"
import { toast } from "sonner"
import {
  cancelModelJob,
  getModelJobStatus,
  importModel as ipcImportModel,
  listModels,
  pullModel as ipcPullModel,
  removeModel as ipcRemoveModel,
  type EngineLifecycleState,
  type ModelInfo,
  type ModelJobStatus,
  type ModelProgressEvent,
} from "@/lib/tauri-commands"

const MAX_UI_LOG_LINES = 500

const INITIAL_JOB_STATUS: ModelJobStatus = {
  job_id: null,
  kind: null,
  state: "idle",
  target: null,
  progress_pct: null,
  logs: [],
  error: null,
  auth_error: false,
  started_at: null,
  finished_at: null,
}

export interface ModelsContextValue {
  models: ModelInfo[]
  modelsDir: string | null
  loading: boolean
  checked: boolean
  error: string | null
  isEmpty: boolean
  job: ModelJobStatus
  removingId: string | null
  refreshModels: () => Promise<void>
  pullModel: (
    repoId: string,
    modelFile?: string,
    alias?: string
  ) => Promise<void>
  importModel: (localPath: string, alias?: string) => Promise<void>
  cancelJob: () => Promise<void>
  removeModel: (modelId: string) => Promise<boolean>
  clearJobLogs: () => void
}

const ModelsContext = createContext<ModelsContextValue | null>(null)

interface ModelsProviderProps {
  engineState?: EngineLifecycleState
  children: ReactNode
}

export function ModelsProvider({ engineState, children }: ModelsProviderProps) {
  const [models, setModels] = useState<ModelInfo[]>([])
  const [modelsDir, setModelsDir] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [checked, setChecked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [job, setJob] = useState<ModelJobStatus>(INITIAL_JOB_STATUS)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const initialProbeDoneRef = useRef(false)

  const refreshModels = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await listModels()
      setModels(result.models)
      setModelsDir(result.models_dir)
      setChecked(true)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setError(message)
      setChecked(true)
    } finally {
      setLoading(false)
    }
  }, [])

  // Hydrate any in-flight/recent transfer job and subscribe to live CLI progress events.
  useEffect(() => {
    let active = true

    void getModelJobStatus()
      .then((status) => {
        if (active) setJob(status)
      })
      .catch(() => {
        // Ignore outside Tauri runtime (e.g. browser preview)
      })

    const unlistenProgress = listen<ModelProgressEvent>(
      "model:progress",
      (event) => {
        if (!active) return
        const payload = event.payload
        setJob((prev) => {
          if (prev.job_id && prev.job_id !== payload.job_id) {
            return prev
          }
          const nextLogs = [...prev.logs, payload.line]
          const trimmedLogs =
            nextLogs.length > MAX_UI_LOG_LINES
              ? nextLogs.slice(nextLogs.length - MAX_UI_LOG_LINES)
              : nextLogs
          return {
            ...prev,
            job_id: payload.job_id,
            kind: payload.kind,
            state: "running",
            progress_pct: payload.progress_pct ?? prev.progress_pct,
            logs: trimmedLogs,
          }
        })
      }
    )

    const unlistenComplete = listen<ModelJobStatus>(
      "model:complete",
      (event) => {
        if (!active) return
        const completed = event.payload
        setJob(completed)

        if (completed.state === "succeeded") {
          toast.success(
            completed.kind === "pull"
              ? `Pulled ${completed.target ?? "model"}`
              : `Imported ${completed.target ?? "model"}`
          )
          void refreshModels()
        } else if (completed.state === "cancelled") {
          toast.info("Model transfer cancelled.")
        } else if (completed.state === "failed") {
          toast.error(
            completed.error ?? "Model transfer failed. Check logs for details."
          )
        }
      }
    )

    return () => {
      active = false
      void unlistenProgress.then((unlisten) => unlisten())
      void unlistenComplete.then((unlisten) => unlisten())
    }
  }, [refreshModels])

  // Auto-check local models once the Phase 1 engine reaches Running or AttachedExternal.
  useEffect(() => {
    const engineHealthy =
      engineState === "Running" || engineState === "AttachedExternal"
    if (engineHealthy && !initialProbeDoneRef.current) {
      initialProbeDoneRef.current = true
      void refreshModels()
    }
  }, [engineState, refreshModels])

  const pullModel = useCallback(
    async (repoId: string, modelFile?: string, alias?: string) => {
      const next = await ipcPullModel(repoId, modelFile, alias)
      setJob(next)
    },
    []
  )

  const importModel = useCallback(
    async (localPath: string, alias?: string) => {
      const next = await ipcImportModel(localPath, alias)
      setJob(next)
    },
    []
  )

  const cancelJob = useCallback(async () => {
    const next = await cancelModelJob()
    setJob(next)
  }, [])

  const removeModel = useCallback(
    async (modelId: string): Promise<boolean> => {
      setRemovingId(modelId)
      try {
        await ipcRemoveModel(modelId)
        toast.success(`Removed ${modelId}`)
        await refreshModels()
        return true
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        toast.error(message)
        return false
      } finally {
        setRemovingId(null)
      }
    },
    [refreshModels]
  )

  const clearJobLogs = useCallback(() => {
    setJob((prev) =>
      prev.state === "running"
        ? prev
        : {
            ...INITIAL_JOB_STATUS,
          }
    )
  }, [])

  const isEmpty = checked && !error && models.length === 0

  const value = useMemo<ModelsContextValue>(
    () => ({
      models,
      modelsDir,
      loading,
      checked,
      error,
      isEmpty,
      job,
      removingId,
      refreshModels,
      pullModel,
      importModel,
      cancelJob,
      removeModel,
      clearJobLogs,
    }),
    [
      models,
      modelsDir,
      loading,
      checked,
      error,
      isEmpty,
      job,
      removingId,
      refreshModels,
      pullModel,
      importModel,
      cancelJob,
      removeModel,
      clearJobLogs,
    ]
  )

  return (
    <ModelsContext.Provider value={value}>{children}</ModelsContext.Provider>
  )
}

export function useModels(): ModelsContextValue {
  const ctx = useContext(ModelsContext)
  if (!ctx) {
    throw new Error("useModels must be used within a ModelsProvider")
  }
  return ctx
}
