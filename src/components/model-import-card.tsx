import { useState, type FormEvent } from "react"
import { open } from "@tauri-apps/plugin-dialog"
import { FolderOpenIcon, UploadIcon } from "lucide-react"

import { Alert, AlertDescription } from "@/components/ui/alert"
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

interface ModelImportCardProps {
  transferRunning: boolean
  onImport: (localPath: string, alias?: string) => Promise<void>
}

export function ModelImportCard({
  transferRunning,
  onImport,
}: ModelImportCardProps) {
  const [localPath, setLocalPath] = useState("")
  const [alias, setAlias] = useState("")
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleBrowse = async () => {
    setValidationError(null)
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Select .litertlm Model File",
        filters: [{ name: "LiteRT-LM Model", extensions: ["litertlm"] }],
      })
      if (typeof selected === "string" && selected.trim()) {
        setLocalPath(selected)
      }
    } catch (err) {
      setValidationError(
        err instanceof Error
          ? err.message
          : "Unable to open native file dialog."
      )
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = localPath.trim()
    if (!trimmed) {
      setValidationError("Select or enter a local .litertlm file path.")
      return
    }
    if (!trimmed.toLowerCase().endsWith(".litertlm")) {
      setValidationError("File must have a .litertlm extension.")
      return
    }
    setValidationError(null)
    try {
      await onImport(trimmed, alias)
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">
            Import Local <span className="font-mono">.litertlm</span>
          </h2>
        </CardTitle>
        <CardDescription>
          Register an offline or custom{" "}
          <code className="font-mono text-xs">.litertlm</code> bundle from disk.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="model-import-path">Model File Path</Label>
              <div className="flex gap-2">
                <Input
                  id="model-import-path"
                  className="font-mono text-xs"
                  placeholder="C:\models\gemma-4-E2B-it.litertlm"
                  value={localPath}
                  disabled={transferRunning}
                  aria-invalid={Boolean(validationError)}
                  onChange={(e) => {
                    setLocalPath(e.target.value)
                    if (validationError) setValidationError(null)
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={transferRunning}
                  onClick={() => void handleBrowse()}
                >
                  <FolderOpenIcon
                    className="mr-1.5 size-4"
                    aria-hidden="true"
                  />
                  Browse…
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="model-import-alias">
                Local Model ID Alias{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Input
                id="model-import-alias"
                className="font-mono text-xs"
                placeholder="custom-gemma"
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

          <Button type="submit" variant="secondary" disabled={transferRunning}>
            <UploadIcon className="mr-1.5 size-4" aria-hidden="true" />
            Import Model
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
