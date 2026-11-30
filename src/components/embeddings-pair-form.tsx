import { Loader2Icon, PlayIcon, SquareIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

interface EmbeddingsPairFormProps {
  inputA: string
  inputB: string
  onChangeA: (value: string) => void
  onChangeB: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
  onClear: () => void
  canSubmit: boolean
  isRunning: boolean
}

export function EmbeddingsPairForm({
  inputA,
  inputB,
  onChangeA,
  onChangeB,
  onSubmit,
  onCancel,
  onClear,
  canSubmit,
  isRunning,
}: EmbeddingsPairFormProps) {
  const hasAnyText = inputA.trim().length > 0 || inputB.trim().length > 0

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="flex flex-col gap-4"
    >
      <div className="grid grid-cols-1 gap-4 @md/main:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="embeddings-input-a">Input A</Label>
          <Textarea
            id="embeddings-input-a"
            value={inputA}
            onChange={(e) => onChangeA(e.target.value)}
            placeholder="Enter primary text to embed..."
            rows={4}
            disabled={isRunning}
            aria-describedby="embeddings-input-a-help"
            className="min-h-28 resize-y"
          />
          <p
            id="embeddings-input-a-help"
            className="text-xs text-muted-foreground"
          >
            Required. Embeds alone if Input B is left empty.
          </p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="embeddings-input-b">Input B (optional)</Label>
          <Textarea
            id="embeddings-input-b"
            value={inputB}
            onChange={(e) => onChangeB(e.target.value)}
            placeholder="Enter comparison text for cosine similarity..."
            rows={4}
            disabled={isRunning}
            aria-describedby="embeddings-input-b-help"
            className="min-h-28 resize-y"
          />
          <p
            id="embeddings-input-b-help"
            className="text-xs text-muted-foreground"
          >
            Leave empty for a single vector, or fill both to compute cosine
            similarity.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={!hasAnyText || isRunning}
        >
          <Trash2Icon className="mr-1.5 size-3.5" aria-hidden="true" />
          Clear Inputs
        </Button>

        <div className="flex items-center gap-2">
          {isRunning && (
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>
              <SquareIcon className="mr-1.5 size-3.5" aria-hidden="true" />
              Cancel
            </Button>
          )}
          <Button type="submit" size="sm" disabled={!canSubmit || isRunning}>
            {isRunning ? (
              <>
                <Loader2Icon
                  className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                Generating...
              </>
            ) : (
              <>
                <PlayIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                Generate Embeddings
              </>
            )}
          </Button>
        </div>
      </div>
    </form>
  )
}
