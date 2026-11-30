import { useCallback, useEffect, useState } from "react"
import { RefreshCwIcon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ResourceHistoryChart } from "@/components/dashboard/resource-history-chart"
import { ResourceMetricsCards } from "@/components/dashboard/resource-metrics-cards"
import { ServiceHealthBar } from "@/components/dashboard/service-health-bar"
import { TodaySummaryCards } from "@/components/dashboard/today-summary-cards"
import { useModels } from "@/hooks/use-models"
import { useRuntimeMetrics } from "@/hooks/use-runtime-metrics"
import { getDateRangeForPreset } from "@/lib/analytics-utils"
import { getAnalytics, type AnalyticsTotals } from "@/lib/tauri-commands"

interface DashboardPageProps {
  onNavigate: (path: string) => void
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { models } = useModels()
  const { metrics, history, error: metricsError, refresh } = useRuntimeMetrics()
  const [todayTotals, setTodayTotals] = useState<AnalyticsTotals | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(true)
  const [summaryError, setSummaryError] = useState<string | null>(null)

  const loadTodaySummary = useCallback(async () => {
    try {
      const bounds = getDateRangeForPreset("today")
      const res = await getAnalytics(
        {
          start_date: bounds.start_date,
          end_date: bounds.end_date,
          model: null,
          endpoint: null,
        },
        1,
        1
      )
      setTodayTotals(res.totals)
      setSummaryError(null)
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : String(err))
    } finally {
      setSummaryLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTodaySummary()
    const timer = setInterval(() => {
      void loadTodaySummary()
    }, 15_000)
    return () => clearInterval(timer)
  }, [loadTodaySummary])

  const fallbackModelName = models[0]?.name ?? models[0]?.id ?? null

  return (
    <div className="flex flex-col gap-6 px-4 py-4 lg:px-6 md:py-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">
            System &amp; Engine Overview
          </h1>
          <p className="text-xs text-muted-foreground">
            Live local runtime health, host resource telemetry, and today&apos;s
            proxy usage
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void refresh()
            void loadTodaySummary()
          }}
        >
          <RefreshCwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          Refresh
        </Button>
      </div>

      {metricsError && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Runtime metrics unavailable</AlertTitle>
          <AlertDescription>{metricsError}</AlertDescription>
        </Alert>
      )}

      {metrics?.duckdb.state === "Error" && (
        <Alert variant="destructive" role="alert">
          <AlertTitle>DuckDB telemetry store error</AlertTitle>
          <AlertDescription>
            {metrics.duckdb.error ??
              "Analytics database failed to initialize on startup."}
          </AlertDescription>
        </Alert>
      )}

      <ServiceHealthBar
        metrics={metrics}
        fallbackModelName={fallbackModelName}
        onNavigate={onNavigate}
      />

      <ResourceMetricsCards metrics={metrics} />

      <ResourceHistoryChart history={history} />

      <TodaySummaryCards
        totals={todayTotals}
        loading={summaryLoading}
        error={summaryError}
        onNavigate={onNavigate}
      />
    </div>
  )
}
