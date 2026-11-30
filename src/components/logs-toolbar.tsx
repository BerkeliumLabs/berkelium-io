import {
  CopyIcon,
  DownloadIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { LogFilterState } from "@/lib/log-format"
import type { LogLevel, LogSource } from "@/lib/tauri-commands"

const LOG_LEVELS: { value: LogLevel; label: string }[] = [
  { value: "debug", label: "DEBUG" },
  { value: "info", label: "INFO" },
  { value: "warn", label: "WARN" },
  { value: "error", label: "ERROR" },
]

const LOG_SOURCES: { value: LogSource; label: string }[] = [
  { value: "serve", label: "serve" },
  { value: "pull", label: "pull" },
  { value: "import", label: "import" },
  { value: "cli", label: "cli" },
]

interface LogsToolbarProps {
  filters: LogFilterState
  hasActiveFilters: boolean
  visibleCount: number
  totalCount: number
  autoScroll: boolean
  onQueryChange: (query: string) => void
  onLevelsChange: (levels: LogLevel[]) => void
  onSourcesChange: (sources: LogSource[]) => void
  onResetFilters: () => void
  onAutoScrollChange: (enabled: boolean) => void
  onCopy: () => void
  onExport: () => void
  onClear: () => void
}

export function LogsToolbar({
  filters,
  hasActiveFilters,
  visibleCount,
  totalCount,
  autoScroll,
  onQueryChange,
  onLevelsChange,
  onSourcesChange,
  onResetFilters,
  onAutoScrollChange,
  onCopy,
  onExport,
  onClear,
}: LogsToolbarProps) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-56 flex-1 sm:max-w-sm">
          <Label htmlFor="logs-search-input" className="sr-only">
            Search logs
          </Label>
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="logs-search-input"
            type="search"
            value={filters.query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search log output..."
            className="pl-8 pr-8 font-mono text-xs"
          />
          {filters.query.length > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search query"
              onClick={() => onQueryChange("")}
              className="absolute top-1/2 right-1.5 -translate-y-1/2"
            >
              <XIcon className="size-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-1">
            <Switch
              id="logs-auto-scroll"
              checked={autoScroll}
              onCheckedChange={onAutoScrollChange}
            />
            <Label
              htmlFor="logs-auto-scroll"
              className="cursor-pointer text-xs font-medium"
            >
              Auto-scroll
            </Label>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onCopy}
            disabled={visibleCount === 0}
          >
            <CopyIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Copy
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onExport}
            disabled={visibleCount === 0}
          >
            <DownloadIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Export .log
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClear}
            disabled={totalCount === 0}
          >
            <Trash2Icon className="mr-1.5 size-3.5" aria-hidden="true" />
            Clear
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Level
            </span>
            <ToggleGroup
              type="multiple"
              variant="outline"
              size="sm"
              aria-label="Filter by severity level"
              value={filters.levels}
              onValueChange={(values) => onLevelsChange(values as LogLevel[])}
            >
              {LOG_LEVELS.map((item) => (
                <ToggleGroupItem
                  key={item.value}
                  value={item.value}
                  className="font-mono text-xs"
                >
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">
              Source
            </span>
            <ToggleGroup
              type="multiple"
              variant="outline"
              size="sm"
              aria-label="Filter by CLI source"
              value={filters.sources}
              onValueChange={(values) => onSourcesChange(values as LogSource[])}
            >
              {LOG_SOURCES.map((item) => (
                <ToggleGroupItem
                  key={item.value}
                  value={item.value}
                  className="font-mono text-xs"
                >
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onResetFilters}
            >
              <RotateCcwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
              Reset filters
            </Button>
          )}
        </div>

        <p className="font-mono text-xs tabular-nums text-muted-foreground">
          {visibleCount.toLocaleString()} / {totalCount.toLocaleString()} lines
        </p>
      </div>
    </div>
  )
}
