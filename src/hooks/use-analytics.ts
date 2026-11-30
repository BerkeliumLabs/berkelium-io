import { useCallback, useEffect, useState } from "react"
import type { DateRange } from "react-day-picker"
import {
  getDateRangeForPreset,
  toLocalDateString,
  type DateRangePreset,
} from "@/lib/analytics-utils"
import { getAnalytics, type AnalyticsResult } from "@/lib/tauri-commands"

const DEFAULT_PAGE_SIZE = 20

export interface UseAnalyticsResult {
  preset: DateRangePreset
  customRange: DateRange | undefined
  model: string
  endpoint: string
  page: number
  pageSize: number
  data: AnalyticsResult | null
  loading: boolean
  error: string | null
  setPreset: (preset: DateRangePreset) => void
  setCustomRange: (range: DateRange | undefined) => void
  setModel: (model: string) => void
  setEndpoint: (endpoint: string) => void
  setPage: (page: number) => void
  refresh: () => Promise<void>
}

export function useAnalytics(): UseAnalyticsResult {
  const [preset, setPresetState] = useState<DateRangePreset>("7d")
  const [customRange, setCustomRangeState] = useState<DateRange | undefined>(
    undefined
  )
  const [model, setModelState] = useState<string>("all")
  const [endpoint, setEndpointState] = useState<string>("all")
  const [page, setPage] = useState<number>(1)
  const [data, setData] = useState<AnalyticsResult | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  const setPreset = useCallback((next: DateRangePreset) => {
    setPresetState(next)
    setPage(1)
  }, [])

  const setCustomRange = useCallback((range: DateRange | undefined) => {
    setCustomRangeState(range)
    setPresetState("custom")
    setPage(1)
  }, [])

  const setModel = useCallback((next: string) => {
    setModelState(next)
    setPage(1)
  }, [])

  const setEndpoint = useCallback((next: string) => {
    setEndpointState(next)
    setPage(1)
  }, [])

  const fetchAnalytics = useCallback(async () => {
    setLoading(true)
    try {
      let start_date: string | null = null
      let end_date: string | null = null

      if (preset === "custom") {
        if (customRange?.from) {
          const fromDate = customRange.from
          const toDate = customRange.to ?? customRange.from
          if (fromDate <= toDate) {
            start_date = toLocalDateString(fromDate)
            end_date = toLocalDateString(toDate)
          } else {
            start_date = toLocalDateString(toDate)
            end_date = toLocalDateString(fromDate)
          }
        }
      } else {
        const bounds = getDateRangeForPreset(preset)
        start_date = bounds.start_date
        end_date = bounds.end_date
      }

      const res = await getAnalytics(
        {
          start_date,
          end_date,
          model: model === "all" ? null : model,
          endpoint: endpoint === "all" ? null : endpoint,
        },
        page,
        DEFAULT_PAGE_SIZE
      )
      setData(res)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [preset, customRange, model, endpoint, page])

  useEffect(() => {
    void fetchAnalytics()
  }, [fetchAnalytics])

  return {
    preset,
    customRange,
    model,
    endpoint,
    page,
    pageSize: DEFAULT_PAGE_SIZE,
    data,
    loading,
    error,
    setPreset,
    setCustomRange,
    setModel,
    setEndpoint,
    setPage,
    refresh: fetchAnalytics,
  }
}
