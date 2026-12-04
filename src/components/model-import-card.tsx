import { useState, type FormEvent } from "react"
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
import { openModelFileDialog } from "@/lib/commands"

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
  const [browsing, setBrowsing] = useState(false)
  const [validationError, setValidationError] = useState<string | null>(null)

  const handleBrowse = async () => {
    setValidationError(null)
    setBrowsing(true)
    try {
      const res = await openModelFileDialog()
      if (typeof res.path === "string" && res.path.trim()) {
        setLocalPath(res.path)
      }
    } catch (err) {
      setValidationError(
        err instanceof Error
          ? `${err.message} You can still enter the model path manually.`
          : "Unable to open native file dialog. Enter the model path manually."
      )
    } finally {
      setBrowsing(false)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = localPath.trim()
    if (!trimmed) {
      setValidationError("Select or enter a local .litertlm or .task file path.")
      return
    }
    const lower = trimmed.toLowerCase()
    if (!lower.endsWith(".litertlm") && !lower.endsWith(".task")) {
      setValidationError("File must have a .litertlm or .task extension.")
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
                  aria-describedby={
                    validationError ? "model-import-error" : undefined
                  }
                  onChange={(e) => {
                    setLocalPath(e.target.value)
                    if (validationError) setValidationError(null)
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={transferRunning || browsing}
                  aria-busy={browsing}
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
            <Alert id="model-import-error" variant="destructive" role="alert">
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
