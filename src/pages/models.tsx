import { useEffect, useRef, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { AlertTriangleIcon, RotateCwIcon } from "lucide-react"

import { ModelDeleteDialog } from "@/components/model-delete-dialog"
import { ModelImportCard } from "@/components/model-import-card"
import { ModelOperationLog } from "@/components/model-operation-log"
import { ModelPullCard } from "@/components/model-pull-card"
import { InstalledModelsTable } from "@/components/models-installed-table"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useModels } from "@/hooks/use-models"
import type { ModelInfo, TokenStatus } from "@/lib/tauri-commands"

interface ModelsPageProps {
  onNavigate: (path: string) => void
}

const DEFAULT_TOKEN_STATUS: TokenStatus = {
  configured: false,
  session_only: false,
}

export function ModelsPage({ onNavigate }: ModelsPageProps) {
  const {
    models,
    modelsDir,
    loading,
    error,
    job,
    removingId,
    refreshModels,
    pullModel,
    importModel,
    cancelJob,
    removeModel,
    clearJobLogs,
  } = useModels()

  const [tokenStatus, setTokenStatus] =
    useState<TokenStatus>(DEFAULT_TOKEN_STATUS)
  const [deleteTarget, setDeleteTarget] = useState<ModelInfo | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")
  const installedHeadingRef = useRef<HTMLHeadingElement | null>(null)

  useEffect(() => {
    let active = true
    void invoke<TokenStatus>("get_hf_token_status")
      .then((status) => {
        if (active) setTokenStatus(status)
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      })
    return () => {
      active = false
    }
  }, [])

  const transferRunning = job.state === "running"

  const handleRefresh = async () => {
    await refreshModels()
    setStatusAnnouncement("Model inventory refreshed.")
  }

  const handleConfirmRemove = async (modelId: string) => {
    const ok = await removeModel(modelId)
    setDeleteTarget(null)
    if (ok) {
      setStatusAnnouncement(`Removed model ${modelId}.`)
      requestAnimationFrame(() => {
        installedHeadingRef.current?.focus()
      })
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 lg:p-6">
      <div role="status" className="sr-only">
        {statusAnnouncement}
      </div>

      <div>
        <h1 className="text-lg font-semibold tracking-tight text-foreground">
          Models
        </h1>
        <p className="text-sm text-muted-foreground">
          Manage local <code className="font-mono text-xs">.litertlm</code>{" "}
          models, pull from Hugging Face, or import bundles from disk.
        </p>
      </div>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to list local models</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs">{error}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRefresh()}
            >
              <RotateCwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <InstalledModelsTable
        models={models}
        modelsDir={modelsDir}
        loading={loading}
        transferRunning={transferRunning}
        removingId={removingId}
        headingRef={installedHeadingRef}
        onRefresh={() => void handleRefresh()}
        onRequestRemove={setDeleteTarget}
      />

      <ModelOperationLog
        job={job}
        onClear={clearJobLogs}
        onNavigateSettings={() => onNavigate("/settings")}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <ModelPullCard
          transferRunning={transferRunning}
          tokenStatus={tokenStatus}
          authError={job.auth_error}
          onPull={pullModel}
          onCancel={cancelJob}
          onNavigateSettings={() => onNavigate("/settings")}
        />

        <ModelImportCard
          transferRunning={transferRunning}
          onImport={importModel}
        />
      </div>

      <ModelDeleteDialog
        model={deleteTarget}
        removing={Boolean(removingId)}
        onOpenChange={(open) => {
          if (!open && !removingId) setDeleteTarget(null)
        }}
        onConfirm={(id) => void handleConfirmRemove(id)}
      />
    </div>
  )
}
