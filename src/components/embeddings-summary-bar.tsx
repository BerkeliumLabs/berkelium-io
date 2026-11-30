import { CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import type { EmbeddingRunResult } from "@/lib/embeddings-api"

interface EmbeddingsSummaryBarProps {
  result: EmbeddingRunResult
}

export function EmbeddingsSummaryBar({ result }: EmbeddingsSummaryBarProps) {
  const dimensions = result.vectors[0]?.dimensions ?? 0

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(result.rawResponse, null, 2)
      )
      toast.success("Copied raw JSON response")
    } catch {
      toast.error("Failed to copy JSON response")
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
        <div className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">Model</dt>
          <dd className="font-mono font-medium text-foreground">
            {result.model}
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">Dimensions</dt>
          <dd className="font-mono tabular-nums font-medium text-foreground">
            {dimensions}
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">Inputs</dt>
          <dd className="font-mono tabular-nums font-medium text-foreground">
            {result.vectors.length}
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">Latency</dt>
          <dd className="font-mono tabular-nums font-medium text-foreground">
            {Math.round(result.latencyMs)} ms
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="text-muted-foreground">Tokens</dt>
          <dd className="font-mono tabular-nums font-medium text-foreground">
            {result.totalTokens !== null
              ? result.totalTokens
              : result.promptTokens !== null
                ? result.promptTokens
                : "—"}
          </dd>
        </div>
      </dl>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => void handleCopyJson()}
        aria-label="Copy raw JSON response"
      >
        <CopyIcon className="mr-1.5 size-3.5" aria-hidden="true" />
        Copy JSON
      </Button>
    </div>
  )
}
