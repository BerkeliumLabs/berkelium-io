import type { LogEntry, LogLevel, LogSource } from "@/lib/tauri-commands"

export const MAX_LOG_ENTRIES = 5000

export interface LogFilterState {
  query: string
  levels: LogLevel[]
  sources: LogSource[]
}

export function formatLogLine(entry: LogEntry): string {
  return `[${entry.timestamp}] [${entry.level.toUpperCase()}] [${entry.source}/${entry.stream}] ${entry.line}`
}

export function formatLogsForExport(entries: LogEntry[]): string {
  return entries.map(formatLogLine).join("\n")
}

export function defaultLogFilename(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  const datePart = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const timePart = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `berkelium-io-logs-${datePart}-${timePart}.log`
}

export function mergeLogBatch(
  existing: LogEntry[],
  incoming: LogEntry[],
  maxEntries: number = MAX_LOG_ENTRIES
): LogEntry[] {
  if (incoming.length === 0) return existing
  const bySeq = new Map<number, LogEntry>()
  for (const entry of existing) {
    bySeq.set(entry.seq, entry)
  }
  for (const entry of incoming) {
    bySeq.set(entry.seq, entry)
  }
  const merged = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq)
  if (merged.length > maxEntries) {
    return merged.slice(merged.length - maxEntries)
  }
  return merged
}

export function filterLogs(
  entries: LogEntry[],
  filters: LogFilterState
): LogEntry[] {
  const trimmed = filters.query.trim().toLowerCase()
  const hasLevels = filters.levels.length > 0
  const hasSources = filters.sources.length > 0

  if (!trimmed && !hasLevels && !hasSources) {
    return entries
  }

  return entries.filter((entry) => {
    if (hasLevels && !filters.levels.includes(entry.level)) {
      return false
    }
    if (hasSources && !filters.sources.includes(entry.source)) {
      return false
    }
    if (trimmed) {
      const haystack = `${entry.line} ${entry.level} ${entry.source}`.toLowerCase()
      if (!haystack.includes(trimmed)) {
        return false
      }
    }
    return true
  })
}
