import { useState } from "react"
import { ChevronDownIcon, ChevronUpIcon, CopyIcon } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import type { EmbeddingVectorResult } from "@/lib/embeddings-api"
import { formatScore, formatVectorPreview } from "@/lib/embeddings-math"

interface EmbeddingsVectorCardProps {
  label: string
  vector: EmbeddingVectorResult
}

export function EmbeddingsVectorCard({
  label,
  vector,
}: EmbeddingsVectorCardProps) {
  const [expanded, setExpanded] = useState(false)
  const preview = formatVectorPreview(vector.values, 12)
  const contentId = `vector-values-${vector.index}`

  const handleCopyVector = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(vector.values))
      toast.success(`Copied vector for ${label}`)
    } catch {
      toast.error(`Failed to copy vector for ${label}`)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
        <div className="min-w-0 flex-1">
          <CardTitle className="text-sm font-medium">{label}</CardTitle>
          <CardDescription className="mt-1 line-clamp-2">
            {vector.inputText}
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void handleCopyVector()}
          aria-label={`Copy vector for ${label}`}
        >
          <CopyIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          Copy Vector
        </Button>
      </CardHeader>

      <CardContent className="flex flex-col gap-3">
        <dl className="grid grid-cols-2 gap-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-muted-foreground">Dimensions</dt>
            <dd className="font-mono font-medium tabular-nums text-foreground">
              {vector.dimensions}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">L2 Norm (||v||₂)</dt>
            <dd className="font-mono font-medium tabular-nums text-foreground">
              {formatScore(vector.l2Norm, 4)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Min</dt>
            <dd className="font-mono font-medium tabular-nums text-foreground">
              {formatScore(vector.min, 5)}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Max</dt>
            <dd className="font-mono font-medium tabular-nums text-foreground">
              {formatScore(vector.max, 5)}
            </dd>
          </div>
        </dl>

        <Collapsible open={expanded} onOpenChange={setExpanded}>
          <div className="rounded-md border border-border bg-muted/20 p-3 font-mono text-xs tabular-nums text-foreground">
            {!expanded ? (
              <div className="break-all">
                [{preview.slice.map((n) => n.toFixed(5)).join(", ")}
                {preview.truncated
                  ? `, ... (+${preview.remaining} more)`
                  : ""}
                ]
              </div>
            ) : (
              <CollapsibleContent id={contentId}>
                <div
                  tabIndex={0}
                  aria-label={`Full vector values for ${label}`}
                  className="max-h-60 overflow-y-auto break-all pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  [{vector.values.map((n) => n.toFixed(6)).join(", ")}]
                </div>
              </CollapsibleContent>
            )}
          </div>

          {preview.truncated && (
            <div className="mt-2">
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={expanded}
                  aria-controls={contentId}
                  aria-label={
                    expanded
                      ? `Collapse vector for ${label}`
                      : `Expand vector for ${label}`
                  }
                >
                  {expanded ? (
                    <>
                      <ChevronUpIcon
                        className="mr-1.5 size-3.5"
                        aria-hidden="true"
                      />
                      Collapse
                    </>
                  ) : (
                    <>
                      <ChevronDownIcon
                        className="mr-1.5 size-3.5"
                        aria-hidden="true"
                      />
                      Expand all {vector.dimensions} values
                    </>
                  )}
                </Button>
              </CollapsibleTrigger>
            </div>
          )}
        </Collapsible>
      </CardContent>
    </Card>
  )
}
