import { CpuIcon, GaugeIcon, MemoryStickIcon, ZapIcon } from "lucide-react"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { formatBytes, formatPercent } from "@/lib/analytics-utils"
import type { RuntimeMetrics } from "@/lib/tauri-commands"

interface ResourceMetricsCardsProps {
  metrics: RuntimeMetrics | null
}

export function ResourceMetricsCards({ metrics }: ResourceMetricsCardsProps) {
  const ramUsed = metrics?.system_ram_used_bytes ?? null
  const ramTotal = metrics?.system_ram_total_bytes ?? null
  const ramPct =
    ramUsed != null && ramTotal != null && ramTotal > 0
      ? Math.min(100, Math.round((ramUsed / ramTotal) * 100))
      : 0

  const gpuLabel =
    metrics?.gpu_util_pct != null
      ? formatPercent(metrics.gpu_util_pct)
      : metrics?.gpu_vram_total_bytes != null
        ? `${formatBytes(metrics.gpu_vram_total_bytes)} VRAM`
        : "N/A"

  const npuLabel =
    metrics?.npu_active == null
      ? "N/A"
      : metrics.npu_active
        ? "Active"
        : "Idle"

  return (
    <section aria-label="Live resource metrics">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>System RAM</span>
              <MemoryStickIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {ramUsed != null ? formatBytes(ramUsed) : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Progress
              value={ramPct}
              aria-label={`System RAM usage ${ramPct}%`}
            />
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {ramTotal != null
                ? `${ramPct}% of ${formatBytes(ramTotal)}`
                : "Sampling memory..."}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>System CPU</span>
              <CpuIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {metrics ? formatPercent(metrics.system_cpu_pct) : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-xs text-muted-foreground">
              Host-wide processor utilization
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>LiteRT-LM Process</span>
              <GaugeIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {metrics?.process_ram_bytes != null
                ? formatBytes(metrics.process_ram_bytes)
                : "N/A"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              {metrics?.process_cpu_pct != null
                ? `CPU: ${formatPercent(metrics.process_cpu_pct)}`
                : "Process metrics unavailable"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-xs">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Accelerators</span>
              <ZapIcon
                className="size-4 text-muted-foreground"
                aria-hidden="true"
              />
            </CardDescription>
            <CardTitle className="font-mono text-2xl tabular-nums">
              {gpuLabel}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono text-xs text-muted-foreground">
              NPU: {npuLabel}
            </p>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
