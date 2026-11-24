"use client";

import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Coins,
  Gauge,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { AnalyticsSummary } from "@/lib/analytics-types";

function formatNumber(n: number): string {
  return n.toLocaleString();
}

export function KpiCards({ summary }: { summary: AnalyticsSummary }) {
  return (
    <section
      aria-label="Key performance indicators"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Total Requests
          </CardTitle>
          <Activity className="size-4 text-muted-foreground" aria-hidden="true" />
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-semibold tabular-nums">
            {formatNumber(summary.total_requests)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatNumber(summary.success_count)} succeeded ·{" "}
            {formatNumber(summary.error_count)} failed
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Success & Failure Rate
          </CardTitle>
          <CheckCircle2
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline gap-3">
            <span className="inline-flex items-center gap-1 font-mono text-2xl font-semibold tabular-nums">
              <CheckCircle2
                className="size-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              {summary.success_rate.toFixed(1)}%
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-sm font-medium tabular-nums text-destructive">
              <AlertCircle className="size-3.5" aria-hidden="true" />
              {summary.failure_rate.toFixed(1)}% fail
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Reliability across all inference calls
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Total Tokens
          </CardTitle>
          <Coins className="size-4 text-muted-foreground" aria-hidden="true" />
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-semibold tabular-nums">
            {formatNumber(summary.total_tokens)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatNumber(summary.prompt_tokens)} in ·{" "}
            {formatNumber(summary.completion_tokens)} out
            {summary.reasoning_tokens > 0
              ? ` · ${formatNumber(summary.reasoning_tokens)} reasoning`
              : ""}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Latency & Throughput
          </CardTitle>
          <Gauge className="size-4 text-muted-foreground" aria-hidden="true" />
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-semibold tabular-nums">
            {summary.avg_latency_ms.toFixed(0)} ms
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            p95 {summary.p95_latency_ms.toFixed(0)} ms
            {summary.avg_ttft_ms !== null
              ? ` · TTFT ${summary.avg_ttft_ms.toFixed(0)} ms`
              : ""}
            {` · ${summary.avg_tokens_per_sec.toFixed(1)} tok/s`}
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
