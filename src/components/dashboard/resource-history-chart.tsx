import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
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
import type { ResourceHistorySample } from "@/hooks/use-runtime-metrics"

interface ResourceHistoryChartProps {
  history: ResourceHistorySample[]
}

const chartConfig = {
  systemCpuPct: {
    label: "System CPU %",
    color: "var(--chart-1)",
  },
  systemRamPct: {
    label: "System RAM %",
    color: "var(--chart-2)",
  },
  processCpuPct: {
    label: "LiteRT-LM CPU %",
    color: "var(--chart-3)",
  },
} satisfies ChartConfig

export function ResourceHistoryChart({ history }: ResourceHistoryChartProps) {
  const latest = history[history.length - 1]
  const summaryText = latest
    ? `Latest sample at ${latest.timeLabel}: System CPU ${latest.systemCpuPct}%, System RAM ${latest.systemRamPct}%${
        latest.processCpuPct != null
          ? `, LiteRT-LM CPU ${latest.processCpuPct}%`
          : ""
      }.`
    : "Collecting live CPU and RAM samples."

  return (
    <Card className="shadow-xs">
      <CardHeader>
        <CardTitle id="resource-history-title">
          Live Resource Utilization
        </CardTitle>
        <CardDescription>
          Rolling 2.5s window for host CPU, host RAM, and LiteRT-LM process CPU
        </CardDescription>
      </CardHeader>
      <CardContent>
        <figure aria-labelledby="resource-history-title">
          <figcaption className="sr-only">{summaryText}</figcaption>
          {history.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
              Sampling live system telemetry...
            </div>
          ) : (
            <ChartContainer
              config={chartConfig}
              className="aspect-auto h-[240px] w-full"
            >
              <AreaChart data={history}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="timeLabel"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={28}
                />
                <YAxis
                  domain={[0, 100]}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                  tickFormatter={(v) => `${v}%`}
                />
                <ChartTooltip
                  cursor={false}
                  content={<ChartTooltipContent indicator="dot" />}
                />
                <Area
                  dataKey="systemRamPct"
                  type="monotone"
                  fill="var(--color-systemRamPct)"
                  fillOpacity={0.18}
                  stroke="var(--color-systemRamPct)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  dataKey="systemCpuPct"
                  type="monotone"
                  fill="var(--color-systemCpuPct)"
                  fillOpacity={0.22}
                  stroke="var(--color-systemCpuPct)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
                <Area
                  dataKey="processCpuPct"
                  type="monotone"
                  fill="var(--color-processCpuPct)"
                  fillOpacity={0.15}
                  stroke="var(--color-processCpuPct)"
                  strokeWidth={2}
                  connectNulls={false}
                  isAnimationActive={false}
                />
                <ChartLegend content={<ChartLegendContent />} />
              </AreaChart>
            </ChartContainer>
          )}
        </figure>
      </CardContent>
    </Card>
  )
}
