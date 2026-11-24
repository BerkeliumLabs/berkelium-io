"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";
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
import type { ModelsAnalyticsResponse } from "@/lib/analytics-types";

export function ModelsAnalyticsClient({
  initialModelId,
}: {
  initialModelId?: string;
}) {
  const [range, setRange] = React.useState<TimeRangeValue>(() => ({
    preset: "7d",
    ...computePresetRange("7d"),
  }));
  const [selectedModel, setSelectedModel] = React.useState<string>(
    initialModelId ?? "",
  );
  const [data, setData] = React.useState<ModelsAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchModels = React.useCallback(async () => {
    const params = new URLSearchParams({
      start: range.start,
      end: range.end,
    });
    if (selectedModel) {
      params.set("model_id", selectedModel);
    }
    const res = await fetch(`/api/analytics/models?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Request failed (${res.status})`);
    }
    return (await res.json()) as ModelsAnalyticsResponse;
  }, [range.start, range.end, selectedModel]);

  const loadModels = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchModels();
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load per-model analytics.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchModels]);

  React.useEffect(() => {
    let active = true;
    fetchModels()
      .then((json) => {
        if (!active) return;
        setData(json);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load per-model analytics.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchModels]);

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pt-0 md:p-6 md:pt-0">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Model Analytics
          </h1>
          <p className="text-sm text-muted-foreground">
            Per-model request volume, token consumption, latency, and
            reliability breakdown.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="model-filter-select">
            Filter by model
          </label>
          <select
            id="model-filter-select"
            value={selectedModel}
            onChange={(e) => setSelectedModel(e.target.value)}
            className="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
          >
            <option value="">All Models</option>
            {data?.models.map((m) => (
              <option key={m.model_id} value={m.model_id}>
                {m.model_id}
              </option>
            ))}
          </select>
          <TimeRangePicker value={range} onChange={setRange} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadModels()}
            disabled={loading}
            aria-label="Refresh model analytics"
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
              Unable to load model analytics
            </CardTitle>
            <CardDescription>{error}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}

      {loading && !data ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : null}

      {data ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Model Comparison
                {selectedModel ? ` — Focused: ${selectedModel}` : ""}
              </CardTitle>
              <CardDescription>
                Select a model row or use the filter above to isolate its
                time-series trends.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.models.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No model inference records found in the selected time range.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Model</th>
                        <th className="py-2 px-3 text-right font-medium">
                          Requests
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Success %
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Failure %
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Prompt
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Completion
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Avg Latency
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          p95 Latency
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Avg TTFT
                        </th>
                        <th className="py-2 pl-3 text-right font-medium">
                          Tok/s
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.models.map((m) => {
                        const isFocused = selectedModel === m.model_id;
                        return (
                          <tr
                            key={m.model_id}
                            className={isFocused ? "bg-muted/50" : undefined}
                          >
                            <td className="py-2.5 pr-4 font-mono text-xs font-medium">
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedModel(
                                    isFocused ? "" : m.model_id,
                                  )
                                }
                                className="text-left hover:underline"
                              >
                                {m.model_id}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.total_requests.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.success_rate.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-destructive">
                              {m.failure_rate.toFixed(1)}%
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.prompt_tokens.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.completion_tokens.toLocaleString()}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.avg_latency_ms.toFixed(0)} ms
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.p95_latency_ms.toFixed(0)} ms
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                              {m.avg_ttft_ms !== null
                                ? `${m.avg_ttft_ms.toFixed(0)} ms`
                                : "—"}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono tabular-nums">
                              {m.avg_tokens_per_sec.toFixed(1)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <UsageCharts
            timeseries={data.timeseries}
            granularity={data.range.granularity}
          />
        </>
      ) : null}
    </main>
  );
}
