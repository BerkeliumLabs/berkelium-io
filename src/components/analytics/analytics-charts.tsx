import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart"
import { formatCompactNumber, formatLatencyMs } from "@/lib/analytics-utils"
import type { AnalyticsResult } from "@/lib/tauri-commands"

interface AnalyticsChartsProps {
  data: AnalyticsResult
}

const tokenChartConfig = {
  prompt_tokens: {
    label: "Prompt tokens",
    color: "var(--chart-1)",
  },
  completion_tokens: {
    label: "Completion tokens",
    color: "var(--chart-2)",
  },
} satisfies ChartConfig

const latencyTimeConfig = {
  avg_latency_ms: {
    label: "Avg latency (ms)",
    color: "var(--chart-3)",
  },
} satisfies ChartConfig

const histogramConfig = {
  count: {
    label: "Requests",
    color: "var(--chart-4)",
  },
} satisfies ChartConfig

function formatBucketLabel(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  if (iso.includes("T00:00:00Z")) {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
  }
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

export function AnalyticsCharts({ data }: AnalyticsChartsProps) {
  const { totals, buckets, latency_percentiles, latency_histogram } = data
  const formattedBuckets = buckets.map((b) => ({
    ...b,
    label: formatBucketLabel(b.bucket_start),
    avg_latency_ms: Math.round(b.avg_latency_ms),
  }))

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription>Total Requests</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {formatCompactNumber(totals.requests)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Error rate: {(totals.error_rate * 100).toFixed(1)}%
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription>Total Tokens</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {formatCompactNumber(totals.total_tokens)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {formatCompactNumber(totals.prompt_tokens)} prompt ·{" "}
              {formatCompactNumber(totals.completion_tokens)} completion
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription>Average Latency</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {totals.requests > 0
                ? formatLatencyMs(totals.avg_latency_ms)
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              p50:{" "}
              {totals.requests > 0
                ? formatLatencyMs(latency_percentiles.p50_ms)
                : "—"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription>p95 Latency</CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {totals.requests > 0
                ? formatLatencyMs(latency_percentiles.p95_ms)
                : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              95th percentile across filtered requests
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="shadow-xs">
        <CardHeader>
          <CardTitle id="token-throughput-title">
            Token Throughput Over Time
          </CardTitle>
          <CardDescription>
            Prompt vs. completion tokens across the selected range
          </CardDescription>
        </CardHeader>
        <CardContent>
          <figure aria-labelledby="token-throughput-title">
            <figcaption className="sr-only">
              Total {formatCompactNumber(totals.prompt_tokens)} prompt tokens and{" "}
              {formatCompactNumber(totals.completion_tokens)} completion tokens
              across {buckets.length} time buckets.
            </figcaption>
            <ChartContainer
              config={tokenChartConfig}
              className="aspect-auto h-[240px] w-full"
            >
              <AreaChart data={formattedBuckets}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={24}
                />
                <YAxis tickLine={false} axisLine={false} width={48} />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent indicator="dot" />}
                />
                <Area
                  dataKey="prompt_tokens"
                  type="monotone"
                  stackId="tokens"
                  fill="var(--color-prompt_tokens)"
                  fillOpacity={0.35}
                  stroke="var(--color-prompt_tokens)"
                  strokeWidth={2}
                />
                <Area
                  dataKey="completion_tokens"
                  type="monotone"
                  stackId="tokens"
                  fill="var(--color-completion_tokens)"
                  fillOpacity={0.35}
                  stroke="var(--color-completion_tokens)"
                  strokeWidth={2}
                />
                <ChartLegend content={<ChartLegendContent />} />
              </AreaChart>
            </ChartContainer>
          </figure>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="shadow-xs">
          <CardHeader>
            <CardTitle id="latency-time-title">Average Latency Trend</CardTitle>
            <CardDescription>
              Mean response time (ms) per time bucket
            </CardDescription>
          </CardHeader>
          <CardContent>
            <figure aria-labelledby="latency-time-title">
              <figcaption className="sr-only">
                Average latency {formatLatencyMs(totals.avg_latency_ms)}, p50{" "}
                {formatLatencyMs(latency_percentiles.p50_ms)}, p95{" "}
                {formatLatencyMs(latency_percentiles.p95_ms)}.
              </figcaption>
              <ChartContainer
                config={latencyTimeConfig}
                className="aspect-auto h-[220px] w-full"
              >
                <AreaChart data={formattedBuckets}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                    minTickGap={24}
                  />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tickFormatter={(v) => `${v}ms`}
                  />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent indicator="dot" />}
                  />
                  <Area
                    dataKey="avg_latency_ms"
                    type="monotone"
                    fill="var(--color-avg_latency_ms)"
                    fillOpacity={0.25}
                    stroke="var(--color-avg_latency_ms)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ChartContainer>
            </figure>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader>
            <CardTitle id="latency-hist-title">
              Latency Distribution Histogram
            </CardTitle>
            <CardDescription>
              Request count by response-time bucket (all filtered rows)
            </CardDescription>
          </CardHeader>
          <CardContent>
            <figure aria-labelledby="latency-hist-title">
              <figcaption className="sr-only">
                Latency distribution across {latency_histogram.length} buckets
                from under 100ms to over 10 seconds.
              </figcaption>
              <ChartContainer
                config={histogramConfig}
                className="aspect-auto h-[220px] w-full"
              >
                <BarChart data={latency_histogram}>
                  <CartesianGrid vertical={false} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tickMargin={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    width={40}
                  />
                  <ChartTooltip
                    cursor={false}
                    content={<ChartTooltipContent indicator="dashed" />}
                  />
                  <Bar
                    dataKey="count"
                    fill="var(--color-count)"
                    radius={[6, 6, 0, 0]}
                  />
                </BarChart>
              </ChartContainer>
            </figure>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
