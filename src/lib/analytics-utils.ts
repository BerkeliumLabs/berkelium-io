export type DateRangePreset = "today" | "7d" | "30d" | "custom"

export interface DateRangeBounds {
  start_date: string
  end_date: string
}

/** Format a local Date as YYYY-MM-DD for DuckDB date filtering. */
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

/** Compute inclusive YYYY-MM-DD bounds for a named preset relative to `now`. */
export function getDateRangeForPreset(
  preset: Exclude<DateRangePreset, "custom">,
  now: Date = new Date()
): DateRangeBounds {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const start = new Date(end)
  if (preset === "7d") {
    start.setDate(start.getDate() - 6)
  } else if (preset === "30d") {
    start.setDate(start.getDate() - 29)
  }
  return {
    start_date: toLocalDateString(start),
    end_date: toLocalDateString(end),
  }
}

/** Format byte counts into human-readable GiB/MiB strings. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return "N/A"
  const gib = 1024 ** 3
  const mib = 1024 ** 2
  if (bytes >= gib) {
    return `${(bytes / gib).toFixed(1)} GB`
  }
  if (bytes >= mib) {
    return `${(bytes / mib).toFixed(0)} MB`
  }
  return `${Math.round(bytes / 1024)} KB`
}

/** Format millisecond durations cleanly for telemetry cards and tables. */
export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—"
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)} s`
  }
  return `${Math.round(ms)} ms`
}

/** Format integer counts with compact k/M suffixes when large. */
export function formatCompactNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "0"
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`
  if (value >= 10_000) return `${(value / 1_000).toFixed(1)}k`
  return value.toLocaleString("en-US")
}

/** Format percentage values to 1 decimal place. */
export function formatPercent(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return "N/A"
  return `${pct.toFixed(1)}%`
}

/** Format ISO timestamp for compact table display. */
export function formatTimestampCompact(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  })
}
