import { InfoIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"

export function LogsExternalNotice() {
  return (
    <Alert role="status">
      <InfoIcon className="size-4" aria-hidden="true" />
      <AlertTitle>Attached to an external LiteRT-LM server</AlertTitle>
      <AlertDescription>
        Stdout and stderr from an externally started{" "}
        <code className="font-mono text-xs">litert-lm serve</code> process
        cannot be streamed here. Output from app-invoked{" "}
        <code className="font-mono text-xs">pull</code>,{" "}
        <code className="font-mono text-xs">import</code>, and CLI commands
        still appears below.
      </AlertDescription>
    </Alert>
  )
}
