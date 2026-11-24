"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { KpiCards } from "@/components/analytics/kpi-cards";
import {
  computePresetRange,
  TimeRangePicker,
  type TimeRangeValue,
} from "@/components/analytics/time-range-picker";
import { UsageCharts } from "@/components/analytics/usage-charts";
import { useTenant } from "@/components/tenant-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { TenantsAnalyticsResponse } from "@/lib/analytics-types";

export function TenantsAnalyticsClient({ isAdmin }: { isAdmin: boolean }) {
  const { tenants, activeTenant } = useTenant();
  const [tenantOverride, setTenantOverride] = React.useState<string | null>(
    null,
  );
  const selectedTenantId = tenantOverride ?? activeTenant?.id ?? "";
  const [range, setRange] = React.useState<TimeRangeValue>(() => ({
    preset: "7d",
    ...computePresetRange("7d"),
  }));
  const [offset, setOffset] = React.useState(0);
  const limit = 25;

  const [data, setData] = React.useState<TenantsAnalyticsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchTenants = React.useCallback(async () => {
    const params = new URLSearchParams({
      start: range.start,
      end: range.end,
      limit: String(limit),
      offset: String(offset),
    });
    if (selectedTenantId) {
      params.set("tenant_id", selectedTenantId);
    }
    const res = await fetch(`/api/analytics/tenants?${params.toString()}`, {
      cache: "no-store",
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(body.error ?? `Request failed (${res.status})`);
    }
    return (await res.json()) as TenantsAnalyticsResponse;
  }, [range.start, range.end, selectedTenantId, offset]);

  const loadTenants = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await fetchTenants();
      setData(json);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to load tenant analytics.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchTenants]);

  React.useEffect(() => {
    let active = true;
    fetchTenants()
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
            : "Failed to load tenant analytics.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTenants]);

  const totalLogs = data?.recent_requests.total ?? 0;

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pt-0 md:p-6 md:pt-0">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Tenant & API Key Analytics
          </h1>
          <p className="text-sm text-muted-foreground">
            Usage, reliability, API key breakdown, and recent inference
            requests scoped to your tenant.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="tenant-filter-select">
            Filter by tenant
          </label>
          <select
            id="tenant-filter-select"
            value={selectedTenantId}
            onChange={(e) => {
              setTenantOverride(e.target.value);
              setOffset(0);
            }}
            className="border-input bg-background h-8 rounded-md border px-2.5 text-xs"
          >
            {isAdmin ? <option value="">All Tenants</option> : null}
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <TimeRangePicker
            value={range}
            onChange={(next) => {
              setRange(next);
              setOffset(0);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadTenants()}
            disabled={loading}
            aria-label="Refresh tenant analytics"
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
              Unable to load tenant analytics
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
            <CardHeader>
              <CardTitle className="text-base">API Key Breakdown</CardTitle>
              <CardDescription>
                Inference volume and reliability by API key
              </CardDescription>
            </CardHeader>
            <CardContent>
              {data.api_keys.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No API key usage recorded in the selected window.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-4 font-medium">API Key</th>
                        <th className="py-2 px-3 font-medium">Tenant</th>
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
                          Total Tokens
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Avg Latency
                        </th>
                        <th className="py-2 pl-3 text-right font-medium">
                          Last Used
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.api_keys.map((row, idx) => (
                        <tr key={`${row.tenant_id ?? "none"}-${row.api_key_id ?? idx}`}>
                          <td className="py-2.5 pr-4">
                            <div className="font-medium">
                              {row.api_key_name ??
                                (row.api_key_id
                                  ? row.api_key_id
                                  : "Session / Anonymous")}
                            </div>
                            {row.api_key_prefix ? (
                              <div className="font-mono text-xs text-muted-foreground">
                                {row.api_key_prefix}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-muted-foreground">
                            {row.tenant_name ?? row.tenant_id ?? "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.total_requests.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.success_rate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-destructive">
                            {row.failure_rate.toFixed(1)}%
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.total_tokens.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {row.avg_latency_ms.toFixed(0)} ms
                          </td>
                          <td className="py-2.5 pl-3 text-right text-xs text-muted-foreground">
                            {row.last_used_at
                              ? new Date(row.last_used_at).toLocaleString()
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="text-base">Recent Requests</CardTitle>
                <CardDescription>
                  Showing {data.recent_requests.items.length} of{" "}
                  {totalLogs.toLocaleString()} recorded inference events
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={offset === 0 || loading}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={offset + limit >= totalLogs || loading}
                  onClick={() => setOffset(offset + limit)}
                >
                  Next
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {data.recent_requests.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No recent requests match the current filter.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b text-xs text-muted-foreground">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Timestamp</th>
                        <th className="py-2 px-3 font-medium">Model</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium">Key / Auth</th>
                        <th className="py-2 px-3 text-right font-medium">
                          Tokens
                        </th>
                        <th className="py-2 px-3 text-right font-medium">
                          Latency
                        </th>
                        <th className="py-2 pl-3 text-right font-medium">
                          Mode
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.recent_requests.items.map((ev) => (
                        <tr key={ev.event_id}>
                          <td className="py-2 pr-3 text-xs text-muted-foreground">
                            {new Date(ev.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2 px-3 font-mono text-xs">
                            {ev.model_id}
                          </td>
                          <td className="py-2 px-3">
                            {ev.status === "success" ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                {ev.http_status} OK
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-destructive">
                                <AlertCircle
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                                {ev.http_status} {ev.error_type ?? "error"}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-xs text-muted-foreground">
                            {ev.api_key_name ?? ev.auth_method}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs tabular-nums">
                            {ev.total_tokens.toLocaleString()}
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-xs tabular-nums">
                            {ev.latency_ms.toFixed(0)} ms
                          </td>
                          <td className="py-2 pl-3 text-right text-xs text-muted-foreground">
                            {ev.stream ? "Stream" : "Sync"}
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
