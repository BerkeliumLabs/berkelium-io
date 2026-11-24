"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import type { TimeSeriesBucket } from "@/lib/analytics-types";

const requestChartConfig: ChartConfig = {
  success_count: { label: "Success", color: "var(--chart-2)" },
  error_count: { label: "Error", color: "var(--destructive)" },
};

const tokenChartConfig: ChartConfig = {
  prompt_tokens: { label: "Prompt tokens", color: "var(--chart-1)" },
  completion_tokens: { label: "Completion tokens", color: "var(--chart-3)" },
};

const latencyChartConfig: ChartConfig = {
  avg_latency_ms: { label: "Avg latency (ms)", color: "var(--chart-4)" },
};

function formatBucketLabel(
  iso: string,
  granularity: "hour" | "day",
): string {
  const date = new Date(iso);
  if (granularity === "hour") {
    return date.toLocaleTimeString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export function UsageCharts({
  timeseries,
  granularity,
}: {
  timeseries: TimeSeriesBucket[];
  granularity: "hour" | "day";
}) {
  if (timeseries.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Usage Trends</CardTitle>
          <CardDescription>
            No inference telemetry recorded in this time window yet.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Request Volume</CardTitle>
          <CardDescription>
            Successful vs. failed inference requests ({granularity}ly)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <section aria-label="Request volume chart">
            <ChartContainer config={requestChartConfig} className="h-64 w-full">
              <BarChart data={timeseries}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatBucketLabel(String(v), granularity)}
                />
                <YAxis tickLine={false} axisLine={false} width={40} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(l) => formatBucketLabel(l, granularity)}
                    />
                  }
                />
                <Bar
                  dataKey="success_count"
                  stackId="req"
                  fill="var(--color-success_count)"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="error_count"
                  stackId="req"
                  fill="var(--color-error_count)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          </section>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Token Consumption</CardTitle>
          <CardDescription>
            Prompt and completion tokens over time
          </CardDescription>
        </CardHeader>
        <CardContent>
          <section aria-label="Token consumption chart">
            <ChartContainer config={tokenChartConfig} className="h-64 w-full">
              <AreaChart data={timeseries}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatBucketLabel(String(v), granularity)}
                />
                <YAxis tickLine={false} axisLine={false} width={48} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(l) => formatBucketLabel(l, granularity)}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey="prompt_tokens"
                  stackId="tok"
                  stroke="var(--color-prompt_tokens)"
                  fill="var(--color-prompt_tokens)"
                  fillOpacity={0.25}
                />
                <Area
                  type="monotone"
                  dataKey="completion_tokens"
                  stackId="tok"
                  stroke="var(--color-completion_tokens)"
                  fill="var(--color-completion_tokens)"
                  fillOpacity={0.25}
                />
              </AreaChart>
            </ChartContainer>
          </section>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-base">Average Latency</CardTitle>
          <CardDescription>
            End-to-end response latency in milliseconds
          </CardDescription>
        </CardHeader>
        <CardContent>
          <section aria-label="Average latency chart">
            <ChartContainer config={latencyChartConfig} className="h-56 w-full">
              <LineChart data={timeseries}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatBucketLabel(String(v), granularity)}
                />
                <YAxis tickLine={false} axisLine={false} width={48} />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(l) => formatBucketLabel(l, granularity)}
                    />
                  }
                />
                <Line
                  type="monotone"
                  dataKey="avg_latency_ms"
                  stroke="var(--color-avg_latency_ms)"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartContainer>
          </section>
        </CardContent>
      </Card>
    </div>
  );
}
