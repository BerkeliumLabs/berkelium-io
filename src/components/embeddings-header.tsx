import { EraserIcon, RefreshCwIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { EmbeddingModelOption } from "@/lib/embedding-models"

interface EmbeddingsHeaderProps {
  models: EmbeddingModelOption[]
  selectedModel: string
  onSelectModel: (modelId: string) => void
  onRefreshModels: () => void
  onClearResults: () => void
  loadingModels: boolean
  isRunning: boolean
  hasResults: boolean
}

export function EmbeddingsHeader({
  models,
  selectedModel,
  onSelectModel,
  onRefreshModels,
  onClearResults,
  loadingModels,
  isRunning,
  hasResults,
}: EmbeddingsHeaderProps) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/50 px-4 py-2.5 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <label htmlFor="embeddings-model-select" className="sr-only">
          Embedding model
        </label>
        <Select
          value={selectedModel}
          onValueChange={onSelectModel}
          disabled={isRunning || models.length === 0}
        >
          <SelectTrigger
            id="embeddings-model-select"
            className="h-8 w-full max-w-sm font-mono text-xs"
            aria-label="Select embedding model"
          >
            <SelectValue placeholder="Select an embedding model" />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <span className="flex items-center gap-2 font-mono text-xs">
                  <span className="truncate">{model.id}</span>
                  {model.size && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {model.size}
                    </Badge>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRefreshModels}
          disabled={loadingModels || isRunning}
          aria-label="Refresh available embedding models"
          title="Refresh available embedding models"
        >
          <RefreshCwIcon
            className={`size-3.5 ${loadingModels ? "animate-spin motion-reduce:animate-none" : ""}`}
            aria-hidden="true"
          />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClearResults}
          disabled={!hasResults || isRunning}
        >
          <EraserIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          Clear Results
        </Button>
      </div>
    </header>
  )
}
