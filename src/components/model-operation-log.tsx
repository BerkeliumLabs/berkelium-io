import { AlertTriangleIcon, TerminalIcon, XIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import type { ModelJobState, ModelJobStatus } from "@/lib/tauri-commands"

interface ModelOperationLogProps {
  job: ModelJobStatus
  onClear: () => void
  onNavigateSettings: () => void
}

function statusLabel(state: ModelJobState): string {
  switch (state) {
    case "running":
      return "Running"
    case "succeeded":
      return "Completed"
    case "failed":
      return "Failed"
    case "cancelled":
      return "Cancelled"
    default:
      return "Idle"
  }
}

function statusVariant(
  state: ModelJobState
): "default" | "secondary" | "destructive" | "outline" {
  switch (state) {
    case "running":
    case "succeeded":
      return "default"
    case "failed":
      return "destructive"
    default:
      return "secondary"
  }
}

export function ModelOperationLog({
  job,
  onClear,
  onNavigateSettings,
}: ModelOperationLogProps) {
  if (job.state === "idle" && job.logs.length === 0) {
    return null
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TerminalIcon
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <CardTitle>
              <h2 className="text-base font-semibold">Transfer Progress</h2>
            </CardTitle>
            <Badge variant={statusVariant(job.state)}>
              {statusLabel(job.state)}
            </Badge>
          </div>
          {job.target && (
            <CardDescription className="font-mono text-xs">
              {job.kind === "pull" ? "Pulling" : "Importing"} {job.target}
            </CardDescription>
          )}
        </div>
        {job.state !== "running" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Clear transfer log"
            onClick={onClear}
          >
            <XIcon className="mr-1 size-3.5" aria-hidden="true" />
            Clear
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {(job.state === "running" || job.progress_pct !== null) && (
          <div className="space-y-1">
            <Progress
              value={job.progress_pct ?? undefined}
              aria-label="Model transfer progress"
            />
            {job.progress_pct !== null && (
              <p className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                {Math.round(job.progress_pct)}%
              </p>
            )}
          </div>
        )}

        {job.error && (
          <Alert variant="destructive" role="alert">
            <AlertTriangleIcon className="size-4" aria-hidden="true" />
            <AlertTitle>
              {job.auth_error
                ? "Hugging Face authentication failed"
                : "Model transfer failed"}
            </AlertTitle>
            <AlertDescription className="space-y-2">
              <p className="font-mono text-xs break-words">{job.error}</p>
              {job.auth_error && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onNavigateSettings}
                >
                  Update HF Token in Settings
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}

        <ScrollArea
          tabIndex={0}
          aria-label="Model operation log output"
          aria-live="off"
          className="h-44 rounded-lg border bg-muted/40 p-3 focus-visible:outline-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring"
        >
          <pre className="whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-foreground">
            {job.logs.length > 0
              ? job.logs.join("\n")
              : "Waiting for litert-lm output..."}
          </pre>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
