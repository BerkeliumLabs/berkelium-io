import { useState, type FormEvent } from "react"
import { DownloadIcon, KeyRoundIcon, SquareIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  CURATED_MODEL_PRESETS,
  listHfRepoFiles,
  type CuratedModelPreset,
  type TokenStatus,
} from "@/lib/tauri-commands"

interface ModelPullCardProps {
  transferRunning: boolean
  tokenStatus: TokenStatus
  authError: boolean
  onPull: (repoId: string, modelFile?: string, alias?: string) => Promise<void>
  onCancel: () => Promise<void>
  onNavigateSettings: () => void
}

export function ModelPullCard({
  transferRunning,
  tokenStatus,
  authError,
  onPull,
  onCancel,
  onNavigateSettings,
}: ModelPullCardProps) {
  const [repoId, setRepoId] = useState("")
  const [modelFile, setModelFile] = useState("")
  const [alias, setAlias] = useState("")
  const [availableFiles, setAvailableFiles] = useState<string[]>([])
  const [validationError, setValidationError] = useState<string | null>(null)

  const refreshAvailableFiles = async (targetRepo: string) => {
    try {
      const files = await listHfRepoFiles(targetRepo)
      setAvailableFiles(files)
      if (files.length === 1) {
        setModelFile(files[0])
      }
    } catch {
      setAvailableFiles([])
    }
  }

  const handlePresetClick = (preset: CuratedModelPreset) => {
    setRepoId(preset.id)
    setModelFile(preset.modelFile ?? "")
    setAvailableFiles([])
    setValidationError(null)
    if (!preset.modelFile) {
      void refreshAvailableFiles(preset.id)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmedRepo = repoId.trim()
    if (!trimmedRepo) {
      setValidationError("Enter a Hugging Face repository ID (owner/name).")
      return
    }
    if (trimmedRepo.startsWith("-")) {
      setValidationError("Repository ID cannot start with '-'.")
      return
    }
    setValidationError(null)
    try {
      await onPull(trimmedRepo, modelFile, alias)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err))
      if (!modelFile.trim()) {
        void refreshAvailableFiles(trimmedRepo)
      }
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">
            Pull from Hugging Face / Registry
          </h2>
        </CardTitle>
        <CardDescription>
          Pick a curated LiteRT-LM model or enter any{" "}
          <code className="font-mono text-xs">owner/repo</code> from Hugging
          Face Hub.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Curated Quick-Pick Presets
          </p>
          <div
            role="group"
            aria-label="Recommended model presets"
            className="grid gap-2 sm:grid-cols-3"
          >
            {CURATED_MODEL_PRESETS.map((preset) => {
              const selected = repoId.trim() === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  disabled={transferRunning}
                  onClick={() => handlePresetClick(preset)}
                  className={`flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
                    selected
                      ? "border-primary bg-accent/50"
                      : "border-border bg-card hover:bg-muted/50"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {preset.label}
                    </span>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {preset.capability}
                    </Badge>
                  </div>
                  <span className="line-clamp-1 font-mono text-[11px] text-muted-foreground">
                    {preset.id}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {preset.sizeHint}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="model-pull-repo">Hugging Face Repository</Label>
              <Input
                id="model-pull-repo"
                className="font-mono text-xs"
                placeholder="litert-community/gemma-4-E2B-it-litert-lm"
                value={repoId}
                disabled={transferRunning}
                aria-invalid={Boolean(validationError)}
                aria-describedby="model-pull-repo-help"
                onChange={(e) => {
                  setRepoId(e.target.value)
                  if (validationError) setValidationError(null)
                }}
              />
              <p
                id="model-pull-repo-help"
                className="text-xs text-muted-foreground"
              >
                Format: <span className="font-mono">owner/repository</span>.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="model-pull-file">
                Model File{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Input
                id="model-pull-file"
                className="font-mono text-xs"
                placeholder="gemma-4-E2B-it.litertlm"
                value={modelFile}
                disabled={transferRunning}
                onChange={(e) => setModelFile(e.target.value)}
              />
              {availableFiles.length > 1 && (
                <div
                  role="group"
                  aria-label="Available .litertlm files"
                  className="flex flex-wrap gap-1.5 pt-1"
                >
                  {availableFiles.map((file) => {
                    const selected = modelFile.trim() === file
                    return (
                      <button
                        key={file}
                        type="button"
                        aria-pressed={selected}
                        disabled={transferRunning}
                        onClick={() => {
                          setModelFile(file)
                          setValidationError(null)
                        }}
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
                          selected
                            ? "border-primary bg-accent/60 text-foreground"
                            : "border-border bg-muted/40 text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        {file}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="model-pull-alias">
                Local Model ID Alias{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Input
                id="model-pull-alias"
                className="font-mono text-xs"
                placeholder="gemma-4-e2b"
                value={alias}
                disabled={transferRunning}
                onChange={(e) => setAlias(e.target.value)}
              />
            </div>
          </div>

          {validationError && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{validationError}</AlertDescription>
            </Alert>
          )}

          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
              authError
                ? "border-destructive bg-destructive/10 text-foreground"
                : "bg-muted/40 text-muted-foreground"
            }`}
          >
            <div className="flex items-center gap-2">
              <KeyRoundIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Hugging Face Token:{" "}
                <strong className="font-medium text-foreground">
                  {tokenStatus.configured
                    ? tokenStatus.session_only
                      ? "Configured (Session Only)"
                      : "Configured"
                    : "Not configured"}
                </strong>
                {!tokenStatus.configured &&
                  " — required only for gated repositories."}
              </span>
            </div>
            <Button
              type="button"
              variant="link"
              size="sm"
              className="h-auto p-0 text-xs"
              onClick={onNavigateSettings}
            >
              Configure in Settings
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={transferRunning}>
              <DownloadIcon className="mr-1.5 size-4" aria-hidden="true" />
              Pull Model
            </Button>
            {transferRunning && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => void onCancel()}
              >
                <SquareIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                Cancel Pull
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
