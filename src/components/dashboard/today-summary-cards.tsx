import {
  ArrowRightIcon,
  ClockIcon,
  HashIcon,
  MessageSquareIcon,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { formatCompactNumber, formatLatencyMs } from "@/lib/analytics-utils"
import type { AnalyticsTotals } from "@/lib/tauri-commands"

interface TodaySummaryCardsProps {
  totals: AnalyticsTotals | null
  loading: boolean
  error: string | null
  onNavigate: (path: string) => void
}

export function TodaySummaryCards({
  totals,
  loading,
  error,
  onNavigate,
}: TodaySummaryCardsProps) {
  const isEmpty = !loading && !error && (totals?.requests ?? 0) === 0

  return (
    <section aria-label="Today's analytics summary" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            Today&apos;s Proxy Activity
          </h2>
          <p className="text-xs text-muted-foreground">
            Requests recorded by the local reverse proxy today
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onNavigate("/analytics")}
        >
          Open Analytics
          <ArrowRightIcon className="ml-1.5 size-3.5" aria-hidden="true" />
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          Unable to load today&apos;s DuckDB summary: {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Today&apos;s Requests</span>
              <MessageSquareIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {totals ? formatCompactNumber(totals.requests) : "0"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Error rate:{" "}
              {totals ? `${(totals.error_rate * 100).toFixed(1)}%` : "0.0%"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Total Tokens Today</span>
              <HashIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {totals ? formatCompactNumber(totals.total_tokens) : "0"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {totals
                ? `${formatCompactNumber(totals.prompt_tokens)} prompt · ${formatCompactNumber(totals.completion_tokens)} completion`
                : "0 prompt · 0 completion"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Average Latency</span>
              <ClockIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {totals && totals.requests > 0
                ? formatLatencyMs(totals.avg_latency_ms)
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              End-to-end proxy response time
            </p>
          </CardContent>
        </Card>
      </div>

      {isEmpty && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed bg-muted/30 px-4 py-3 text-sm">
          <span className="text-muted-foreground">
            No inference requests recorded today yet. Send a prompt in Chat or
            install a model to see live telemetry.
          </span>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate("/chat")}
            >
              Open Chat
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => onNavigate("/models")}
            >
              Models
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
