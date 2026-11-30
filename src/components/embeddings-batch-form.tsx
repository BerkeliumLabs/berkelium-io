import { useRef } from "react"
import {
  Loader2Icon,
  PlayIcon,
  PlusIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import type { BatchInputRow } from "@/lib/embeddings-api"

interface EmbeddingsBatchFormProps {
  rows: BatchInputRow[]
  readyCount: number
  onAddRow: () => void
  onUpdateRow: (id: string, text: string) => void
  onRemoveRow: (id: string) => void
  onClear: () => void
  onSubmit: () => void
  onCancel: () => void
  canSubmit: boolean
  isRunning: boolean
}

export function EmbeddingsBatchForm({
  rows,
  readyCount,
  onAddRow,
  onUpdateRow,
  onRemoveRow,
  onClear,
  onSubmit,
  onCancel,
  canSubmit,
  isRunning,
}: EmbeddingsBatchFormProps) {
  const textareaRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())
  const hasAnyText = rows.some((row) => row.text.trim().length > 0)

  const handleRemove = (index: number, id: string) => {
    if (rows.length <= 1) return
    const fallbackRow = rows[index - 1] ?? rows[index + 1]
    onRemoveRow(id)
    if (fallbackRow) {
      requestAnimationFrame(() => {
        textareaRefs.current.get(fallbackRow.id)?.focus()
      })
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        onSubmit()
      }}
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-3">
        {rows.map((row, index) => {
          const inputId = `embeddings-batch-input-${row.id}`
          const rowNumber = index + 1
          return (
            <div key={row.id} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={inputId} className="font-mono text-xs">
                  Input #{rowNumber}
                </Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => handleRemove(index, row.id)}
                  disabled={rows.length <= 1 || isRunning}
                  aria-label={`Remove input row #${rowNumber}`}
                  title={`Remove input row #${rowNumber}`}
                >
                  <XIcon className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
              <Textarea
                ref={(el) => {
                  if (el) {
                    textareaRefs.current.set(row.id, el)
                  } else {
                    textareaRefs.current.delete(row.id)
                  }
                }}
                id={inputId}
                value={row.text}
                onChange={(e) => onUpdateRow(row.id, e.target.value)}
                placeholder={`Enter text for input #${rowNumber}...`}
                rows={2}
                disabled={isRunning}
                className="min-h-16 resize-y"
              />
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAddRow}
            disabled={isRunning}
          >
            <PlusIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Add Input
          </Button>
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
          <span className="text-xs text-muted-foreground">
            {readyCount} non-empty input{readyCount === 1 ? "" : "s"} ready
            (empty rows are skipped)
          </span>
        </div>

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
