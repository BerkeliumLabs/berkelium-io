import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { listenEvent } from "@/lib/api-client"

import {
  defaultLogFilename,
  filterLogs,
  formatLogsForExport,
  MAX_LOG_ENTRIES,
  mergeLogBatch,
  type LogFilterState,
} from "@/lib/log-format"
import {
  clearLogs,
  getLogs,
  type LogEntry,
  type LogLevel,
  type LogSource,
} from "@/lib/commands"

const DEFAULT_FILTERS: LogFilterState = {
  query: "",
  levels: [],
  sources: [],
}

export function useLogs() {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filters, setFilters] = useState<LogFilterState>(DEFAULT_FILTERS)

  const pendingRef = useRef<LogEntry[]>([])
  const flushTimerRef = useRef<number | null>(null)

  const flushPending = useCallback(() => {
    flushTimerRef.current = null
    if (pendingRef.current.length === 0) return
    const batch = pendingRef.current
    pendingRef.current = []
    setEntries((prev) => mergeLogBatch(prev, batch, MAX_LOG_ENTRIES))
  }, [])

  useEffect(() => {
    let active = true
    let unlisten: (() => void) | null = null

    async function init() {
      try {
        // Subscribe before hydrating so no events emitted mid-fetch are lost.
        unlisten = listenEvent<LogEntry>("litert-log", (payload) => {
          if (!active) return
          pendingRef.current.push(payload)
          if (flushTimerRef.current === null) {
            flushTimerRef.current = window.setTimeout(flushPending, 100)
          }
        })

        const snapshot = await getLogs()
        if (!active) return
        setEntries((prev) => mergeLogBatch(snapshot, prev, MAX_LOG_ENTRIES))
        setError(null)
      } catch (err) {
        if (!active) return
        const message =
          err instanceof Error ? err.message : "Failed to load CLI logs."
        setError(message)
      } finally {
        if (active) setLoading(false)
      }
    }

    void init()

    return () => {
      active = false
      if (flushTimerRef.current !== null) {
        window.clearTimeout(flushTimerRef.current)
        flushTimerRef.current = null
      }
      pendingRef.current = []
      if (unlisten) unlisten()
    }
  }, [flushPending])

  const filteredEntries = useMemo(
    () => filterLogs(entries, filters),
    [entries, filters]
  )

  const hasActiveFilters =
    filters.query.trim().length > 0 ||
    filters.levels.length > 0 ||
    filters.sources.length > 0

  const setQuery = useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, query }))
  }, [])

  const setLevels = useCallback((levels: LogLevel[]) => {
    setFilters((prev) => ({ ...prev, levels }))
  }, [])

  const setSources = useCallback((sources: LogSource[]) => {
    setFilters((prev) => ({ ...prev, sources }))
  }, [])

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
  }, [])

  const clear = useCallback(async () => {
    pendingRef.current = []
    await clearLogs()
    setEntries([])
  }, [])

  const exportFiltered = useCallback(async (): Promise<{
    saved: boolean
    path?: string
    count: number
  }> => {
    const filename = defaultLogFilename()
    const content = formatLogsForExport(filteredEntries)
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = filename
    anchor.tabIndex = -1
    anchor.setAttribute("aria-hidden", "true")
    anchor.style.display = "none"
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    return { saved: true, path: filename, count: filteredEntries.length }
  }, [filteredEntries])

  return {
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
  }
}
