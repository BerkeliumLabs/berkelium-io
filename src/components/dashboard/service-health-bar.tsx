import {
  ActivityIcon,
  ArrowRightIcon,
  BoxIcon,
  DatabaseIcon,
  ServerIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import type {
  DuckdbLifecycleState,
  EngineLifecycleState,
  ProxyLifecycleState,
  RuntimeMetrics,
} from "@/lib/tauri-commands"

interface ServiceHealthBarProps {
  metrics: RuntimeMetrics | null
  fallbackModelName: string | null
  onNavigate: (path: string) => void
}

function engineBadgeVariant(
  state?: EngineLifecycleState
): "default" | "secondary" | "destructive" | "outline" {
  if (state === "Running" || state === "AttachedExternal") return "default"
  if (state === "Error") return "destructive"
  return "secondary"
}

function engineLabel(state?: EngineLifecycleState): string {
  if (!state) return "Checking"
  if (state === "AttachedExternal") return "Attached"
  return state
}

function proxyBadgeVariant(
  state?: ProxyLifecycleState
): "default" | "secondary" | "destructive" {
  if (state === "Running") return "default"
  if (state === "Error") return "destructive"
  return "secondary"
}

function duckdbBadgeVariant(
  state?: DuckdbLifecycleState
): "default" | "secondary" | "destructive" {
  if (state === "Ready") return "default"
  if (state === "Error") return "destructive"
  return "secondary"
}

export function ServiceHealthBar({
  metrics,
  fallbackModelName,
  onNavigate,
}: ServiceHealthBarProps) {
  const activeModel = metrics?.active_model ?? fallbackModelName
  const modelSourceHint = metrics?.active_model
    ? "Last queried model"
    : fallbackModelName
      ? "First installed model"
      : "No model installed"

  return (
    <section aria-label="Service health">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-xs">
          <CardContent className="flex items-start justify-between gap-3 pt-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ServerIcon className="size-3.5" aria-hidden="true" />
                <span>LiteRT-LM Engine</span>
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">
                127.0.0.1:{metrics?.engine.port ?? 19379}
              </p>
              {metrics?.engine.error && (
                <p role="alert" className="text-xs text-destructive">
                  {metrics.engine.error}
                </p>
              )}
            </div>
            <Badge variant={engineBadgeVariant(metrics?.engine.state)}>
              {engineLabel(metrics?.engine.state)}
            </Badge>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardContent className="flex items-start justify-between gap-3 pt-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ActivityIcon className="size-3.5" aria-hidden="true" />
                <span>Reverse Proxy</span>
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">
                127.0.0.1:{metrics?.proxy.port ?? 9379}
              </p>
              {metrics?.proxy.error && (
                <p role="alert" className="text-xs text-destructive">
                  {metrics.proxy.error}
                </p>
              )}
            </div>
            <Badge variant={proxyBadgeVariant(metrics?.proxy.state)}>
              {metrics?.proxy.state ?? "Checking"}
            </Badge>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardContent className="flex items-start justify-between gap-3 pt-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <DatabaseIcon className="size-3.5" aria-hidden="true" />
                <span>DuckDB Telemetry</span>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {metrics?.duckdb.state === "Ready"
                  ? "Recording /v1/* traffic"
                  : metrics?.duckdb.error ?? "Initializing store"}
              </p>
              {metrics?.duckdb.error && (
                <p role="alert" className="text-xs text-destructive">
                  {metrics.duckdb.error}
                </p>
              )}
            </div>
            <Badge variant={duckdbBadgeVariant(metrics?.duckdb.state)}>
              {metrics?.duckdb.state ?? "Checking"}
            </Badge>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardContent className="flex items-start justify-between gap-3 pt-4">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <BoxIcon className="size-3.5" aria-hidden="true" />
                <span>Active Model</span>
              </div>
              <p
                className="truncate font-mono text-sm font-semibold text-foreground"
                title={activeModel ?? "None"}
              >
                {activeModel ?? "None"}
              </p>
              <p className="text-xs text-muted-foreground">{modelSourceHint}</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 px-2 text-xs"
              onClick={() => onNavigate("/models")}
              aria-label="Manage models"
            >
              Models
              <ArrowRightIcon className="ml-1 size-3" aria-hidden="true" />
            </Button>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
