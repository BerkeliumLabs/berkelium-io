import { useCallback, useEffect, useRef, useState } from "react"
import { getRuntimeMetrics, type RuntimeMetrics } from "@/lib/tauri-commands"

const POLL_INTERVAL_MS = 2500
const MAX_HISTORY_SAMPLES = 30

export interface ResourceHistorySample {
  timeLabel: string
  systemCpuPct: number
  systemRamPct: number
  processCpuPct: number | null
}

export interface UseRuntimeMetricsResult {
  metrics: RuntimeMetrics | null
  history: ResourceHistorySample[]
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
}

export function useRuntimeMetrics(): UseRuntimeMetricsResult {
  const [metrics, setMetrics] = useState<RuntimeMetrics | null>(null)
  const [history, setHistory] = useState<ResourceHistorySample[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const inFlightRef = useRef(false)

  const fetchOnce = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    try {
      const snapshot = await getRuntimeMetrics()
      setMetrics(snapshot)
      setError(null)

      const ramPct =
        snapshot.system_ram_total_bytes > 0
          ? Number(
              (
                (snapshot.system_ram_used_bytes /
                  snapshot.system_ram_total_bytes) *
                100
              ).toFixed(1)
            )
          : 0
      const timeLabel = new Date(snapshot.timestamp).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
      const sample: ResourceHistorySample = {
        timeLabel,
        systemCpuPct: Number(snapshot.system_cpu_pct.toFixed(1)),
        systemRamPct: ramPct,
        processCpuPct:
          snapshot.process_cpu_pct != null
            ? Number(snapshot.process_cpu_pct.toFixed(1))
            : null,
      }
      setHistory((prev) => [...prev.slice(-(MAX_HISTORY_SAMPLES - 1)), sample])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const loop = async () => {
      await fetchOnce()
      if (!cancelled) {
        timer = setTimeout(loop, POLL_INTERVAL_MS)
      }
    }

    void loop()

    return () => {
      cancelled = true
      if (timer) {
        clearTimeout(timer)
      }
    }
  }, [fetchOnce])

  return { metrics, history, loading, error, refresh: fetchOnce }
}
