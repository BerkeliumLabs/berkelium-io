"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, BarChart3, RefreshCw } from "lucide-react";
import { KpiCards } from "@/components/analytics/kpi-cards";
import {
  computePresetRange,
  TimeRangePicker,
  type TimeRangeValue,
} from "@/components/analytics/time-range-picker";
import { UsageCharts } from "@/components/analytics/usage-charts";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { OverviewAnalyticsResponse } from "@/lib/analytics-types";

export function DashboardClient() {
  const [range, setRange] = React.useState<TimeRangeValue>(() => ({
    preset: "7d",
    ...computePresetRange("7d"),
  }));
  const [data, setData] = React.useState<OverviewAnalyticsResponse | null>(
    null,
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchOverview = React.useCallback(async () => {
    const params = new URLSearchParams({
      start: range.start,
      end: range.end,
    });
    const res = await fetch(`/api/analytics/overview?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Request failed (${res.status})`);
    }
    return (await res.json()) as OverviewAnalyticsResponse;
  }, [range.start, range.end]);

  const loadOverview = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchOverview();
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load usage overview.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchOverview]);

  React.useEffect(() => {
    let active = true;
    fetchOverview()
      .then((json) => {
        if (!active) return;
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load usage overview.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOverview]);

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pt-0 md:p-6 md:pt-0">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Overall model inferencing usage, reliability, and latency across the
            platform.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <TimeRangePicker value={range} onChange={setRange} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadOverview()}
            disabled={loading}
            aria-label="Refresh dashboard metrics"
          >
            <RefreshCw
              className={`size-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {error ? (
        <Card role="alert">
          <CardHeader>
            <CardTitle className="text-base text-destructive">
              Unable to load analytics
            </CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          <KpiCards summary={data.summary} />

          <UsageCharts
            timeseries={data.timeseries}
            granularity={data.range.granularity}
          />

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Top Models</CardTitle>
                <CardDescription>
                  Most active models in the selected window
                </CardDescription>
              </div>
              <Button asChild variant="outline" size="sm">
                <Link href="/analytics/models">
                  <BarChart3 className="mr-1.5 size-3.5" aria-hidden="true" />
                  View by model
                  <ArrowRight className="ml-1.5 size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {data.top_models.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No model requests recorded yet. Send a chat completion to{" "}
                  <code className="font-mono text-xs">/v1/chat/completions</code>{" "}
                  to populate usage metrics.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Model</th>
                        <th className="py-2 px-4 text-right font-medium">
                          Requests
                        </th>
                        <th className="py-2 px-4 text-right font-medium">
                          Success Rate
                        </th>
                        <th className="py-2 px-4 text-right font-medium">
                          Failure Rate
                        </th>
                        <th className="py-2 px-4 text-right font-medium">
                          Total Tokens
                        </th>
                        <th className="py-2 pl-4 text-right font-medium">
                          Avg Latency
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.top_models.map((m) => (
                        <tr key={m.model_id}>
                          <td className="py-2.5 pr-4 font-mono text-xs font-medium">
                            <Link
                              href={`/analytics/models?model=${encodeURIComponent(m.model_id)}`}
                              className="hover:underline"
                            >
                              {m.model_id}
                            </Link>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {m.total_requests.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {m.success_rate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-destructive">
                            {m.failure_rate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {m.total_tokens.toLocaleString()}
                          </td>
                          <td className="py-2.5 pl-4 text-right font-mono tabular-nums">
                            {m.avg_latency_ms.toFixed(0)} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </main>
  );
}
