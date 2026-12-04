import { AlertTriangleIcon, BarChart3Icon } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { AnalyticsCharts } from "@/components/analytics/analytics-charts"
import { AnalyticsFiltersBar } from "@/components/analytics/analytics-filters-bar"
import { RequestHistoryTable } from "@/components/analytics/request-history-table"
import { useAnalytics } from "@/hooks/use-analytics"

interface AnalyticsPageProps {
  onNavigate: (path: string) => void
}

export function AnalyticsPage({ onNavigate }: AnalyticsPageProps) {
  const {
    preset,
    customRange,
    model,
    endpoint,
    page,
    pageSize,
    data,
    loading,
    error,
    setPreset,
    setCustomRange,
    setModel,
    setEndpoint,
    setPage,
    refresh,
  } = useAnalytics()

  const isEmpty = !loading && !error && data != null && data.total_rows === 0

  return (
    <div className="flex flex-col gap-6 px-4 py-4 lg:px-6 md:py-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">
          Proxy Telemetry &amp; Analytics
        </h1>
        <p className="text-xs text-muted-foreground">
          Inspect historical token throughput, latency percentiles, and request
          logs from SQLite
        </p>
      </div>

      <AnalyticsFiltersBar
        preset={preset}
        customRange={customRange}
        model={model}
        endpoint={endpoint}
        availableModels={data?.available_models ?? []}
        availableEndpoints={data?.available_endpoints ?? []}
        loading={loading}
        onPresetChange={setPreset}
        onCustomRangeChange={setCustomRange}
        onModelChange={setModel}
        onEndpointChange={setEndpoint}
        onRefresh={() => {
          void refresh()
        }}
      />

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Unable to load analytics</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {isEmpty && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed bg-muted/20 px-6 py-12 text-center">
          <BarChart3Icon
            className="size-8 text-muted-foreground"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <h2 className="text-base font-semibold">
              No telemetry matching this filter
            </h2>
            <p className="max-w-md text-sm text-muted-foreground">
              Send a chat completion or embedding request through the local
              proxy, or widen the selected date range.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => onNavigate("/chat")}>
              Open Chat
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onNavigate("/models")}
            >
              Manage Models
            </Button>
          </div>
        </div>
      )}

      {data && data.total_rows > 0 && (
        <>
          <AnalyticsCharts data={data} />
          <RequestHistoryTable
            rows={data.rows}
            totalRows={data.total_rows}
            page={page}
            pageSize={pageSize}
            loading={loading}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  )
}
