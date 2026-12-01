import { useEffect, useRef } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDownIcon, RotateCcwIcon, TerminalIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { LogEntry, LogLevel } from "@/lib/tauri-commands"

interface LogsViewerProps {
  entries: LogEntry[]
  totalCount: number
  loading: boolean
  autoScroll: boolean
  hasActiveFilters: boolean
  onAutoScrollChange: (enabled: boolean) => void
  onResetFilters: () => void
}

function formatShortTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const pad = (n: number, len = 2) => String(n).padStart(len, "0")
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function levelBadgeVariant(
  level: LogLevel
): "default" | "secondary" | "destructive" | "outline" {
  switch (level) {
    case "error":
      return "destructive"
    case "warn":
      return "default"
    case "info":
      return "secondary"
    default:
      return "outline"
  }
}

export function LogsViewer({
  entries,
  totalCount,
  loading,
  autoScroll,
  hasActiveFilters,
  onAutoScrollChange,
  onResetFilters,
}: LogsViewerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const programmaticScrollRef = useRef(false)

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 26,
    measureElement: (el) => el.getBoundingClientRect().height,
    overscan: 20,
  })

  useEffect(() => {
    if (!autoScroll || entries.length === 0) return
    programmaticScrollRef.current = true
    virtualizer.scrollToIndex(entries.length - 1, { align: "end" })
    const timer = window.setTimeout(() => {
      programmaticScrollRef.current = false
    }, 50)
    return () => window.clearTimeout(timer)
  }, [autoScroll, entries.length, virtualizer])

  const handleScroll = () => {
    if (programmaticScrollRef.current) return
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (autoScroll && distanceFromBottom > 36) {
      onAutoScrollChange(false)
    }
  }

  const handleJumpToLatest = () => {
    onAutoScrollChange(true)
    if (entries.length > 0) {
      programmaticScrollRef.current = true
      virtualizer.scrollToIndex(entries.length - 1, { align: "end" })
      window.setTimeout(() => {
        programmaticScrollRef.current = false
      }, 50)
    }
  }

  if (loading && totalCount === 0) {
    return (
      <div className="flex min-h-80 flex-1 items-center justify-center rounded-lg border bg-card p-6">
        <p className="font-mono text-xs text-muted-foreground">
          Loading session logs...
        </p>
      </div>
    )
  }

  if (totalCount === 0) {
    return (
      <div className="flex min-h-80 flex-1 flex-col items-center justify-center gap-2 rounded-lg border bg-card p-8 text-center">
        <TerminalIcon
          className="size-6 text-muted-foreground"
          aria-hidden="true"
        />
        <h2 className="text-sm font-semibold">No CLI logs captured yet</h2>
        <p className="max-w-md text-xs text-muted-foreground">
          Verbose output from{" "}
          <code className="font-mono">litert-lm serve --verbose</code> and model{" "}
          <code className="font-mono">pull</code> /{" "}
          <code className="font-mono">import</code> commands will stream here
          automatically.
        </p>
      </div>
    )
  }

  if (entries.length === 0 && hasActiveFilters) {
    return (
      <div className="flex min-h-80 flex-1 flex-col items-center justify-center gap-3 rounded-lg border bg-card p-8 text-center">
        <h2 className="text-sm font-semibold">No logs match current filters</h2>
        <p className="text-xs text-muted-foreground">
          Try adjusting your search query, severity level, or source filter.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onResetFilters}
        >
          <RotateCcwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          Reset filters
        </Button>
      </div>
    )
  }

  const virtualItems = virtualizer.getVirtualItems()

  return (
    <div className="relative flex min-h-80 flex-1 flex-col overflow-hidden rounded-lg border bg-card">
      <div
        ref={scrollRef}
        role="log"
        aria-live="off"
        aria-label="CLI log output"
        tabIndex={0}
        onScroll={handleScroll}
        className="h-[calc(100vh-18rem)] min-h-80 w-full overflow-x-hidden overflow-y-auto px-3 py-2 font-mono text-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualItems.map((virtualRow) => {
            const entry = entries[virtualRow.index]
            if (!entry) return null
            return (
              <div
                key={entry.seq}
                ref={virtualizer.measureElement}
                data-index={virtualRow.index}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  transform: `translateY(${virtualRow.start}px)`,
                }}
                className="flex items-start gap-2 py-0.5 leading-5"
              >
                <span
                  title={entry.timestamp}
                  className="shrink-0 tabular-nums text-muted-foreground"
                >
                  {formatShortTime(entry.timestamp)}
                </span>
                <Badge
                  variant={levelBadgeVariant(entry.level)}
                  className="h-4.5 w-13 shrink-0 justify-center rounded-sm px-1 font-mono text-[11px] uppercase"
                >
                  {entry.level}
                </Badge>
                <span className="w-22 shrink-0 truncate text-muted-foreground">
                  [{entry.source}/{entry.stream}]
                </span>
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-foreground">
                  {entry.line}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {!autoScroll && entries.length > 0 && (
        <div className="pointer-events-none absolute right-4 bottom-4">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={handleJumpToLatest}
            className="pointer-events-auto border shadow-md"
          >
            <ArrowDownIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Jump to latest
          </Button>
        </div>
      )}
    </div>
  )
}
