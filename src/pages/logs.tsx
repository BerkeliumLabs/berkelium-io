import { useState } from "react"
import { AlertTriangleIcon } from "lucide-react"
import { toast } from "sonner"

import { LogsExternalNotice } from "@/components/logs-external-notice"
import { LogsToolbar } from "@/components/logs-toolbar"
import { LogsViewer } from "@/components/logs-viewer"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useLogs } from "@/hooks/use-logs"
import { formatLogsForExport } from "@/lib/log-format"
import type { EngineLifecycleState } from "@/lib/tauri-commands"

interface LogsPageProps {
  engineState?: EngineLifecycleState
}

export function LogsPage({ engineState }: LogsPageProps) {
  const {
    entries,
    filteredEntries,
    loading,
    error,
    filters,
    hasActiveFilters,
    setQuery,
    setLevels,
    setSources,
    resetFilters,
    clear,
    exportFiltered,
  } = useLogs()

  const [autoScroll, setAutoScroll] = useState(true)
  const [statusMessage, setStatusMessage] = useState("")

  const handleCopy = async () => {
    if (filteredEntries.length === 0) return
    try {
      const text = formatLogsForExport(filteredEntries)
      await navigator.clipboard.writeText(text)
      const msg = `Copied ${filteredEntries.length} log ${filteredEntries.length === 1 ? "line" : "lines"} to clipboard.`
      toast.success(msg)
      setStatusMessage(msg)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to copy logs."
      toast.error(message)
      setStatusMessage(message)
    }
  }

  const handleExport = async () => {
    if (filteredEntries.length === 0) return
    try {
      const result = await exportFiltered()
      if (!result.saved) return
      const msg = `Exported ${result.count} log ${result.count === 1 ? "line" : "lines"}.`
      toast.success(msg)
      setStatusMessage(msg)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to export log file."
      toast.error(message)
      setStatusMessage(message)
    }
  }

  const handleClear = async () => {
    try {
      await clear()
      const msg = "Cleared CLI log buffer."
      toast.success(msg)
      setStatusMessage(msg)
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to clear log buffer."
      toast.error(message)
      setStatusMessage(message)
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 lg:p-6">
      <div className="sr-only" role="status">
        {statusMessage}
      </div>

      {engineState === "AttachedExternal" && <LogsExternalNotice />}

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to load logs</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <LogsToolbar
        filters={filters}
        hasActiveFilters={hasActiveFilters}
        visibleCount={filteredEntries.length}
        totalCount={entries.length}
        autoScroll={autoScroll}
        onQueryChange={setQuery}
        onLevelsChange={setLevels}
        onSourcesChange={setSources}
        onResetFilters={() => {
          resetFilters()
          setStatusMessage("Reset log filters.")
        }}
        onAutoScrollChange={setAutoScroll}
        onCopy={() => void handleCopy()}
        onExport={() => void handleExport()}
        onClear={() => void handleClear()}
      />

      <LogsViewer
        entries={filteredEntries}
        totalCount={entries.length}
        loading={loading}
        autoScroll={autoScroll}
        hasActiveFilters={hasActiveFilters}
        onAutoScrollChange={setAutoScroll}
        onResetFilters={() => {
          resetFilters()
          setStatusMessage("Reset log filters.")
        }}
      />
    </div>
  )
}
