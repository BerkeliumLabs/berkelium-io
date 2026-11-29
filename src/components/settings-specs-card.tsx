import { CpuIcon, MemoryStickIcon, RefreshCwIcon } from "lucide-react"

import type { SystemSpecs } from "@/hooks/use-settings"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"

interface SettingsSpecsCardProps {
  specs: SystemSpecs | null
  loading: boolean
  error: string | null
  onRefresh: () => void
}

function formatGib(bytes: number): string {
  const gib = bytes / (1024 * 1024 * 1024)
  return `${gib.toFixed(1)} GB`
}

export function SettingsSpecsCard({
  specs,
  loading,
  error,
  onRefresh,
}: SettingsSpecsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>System Specifications</CardTitle>
        <CardDescription>
          Detected hardware used to bound local LiteRT-LM runtime limits.
        </CardDescription>
        <CardAction>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            disabled={loading}
          >
            <RefreshCwIcon
              className={`mr-1.5 size-3.5 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {loading ? "Probing..." : "Refresh"}
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent>
        {error && (
          <Alert variant="destructive" role="alert" className="mb-4">
            <AlertTitle>Hardware probe failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading && !specs ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : specs ? (
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-md border border-border bg-muted/40 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <CpuIcon className="size-3.5" aria-hidden="true" />
                Processor
              </dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {specs.cpu_brand}
              </dd>
              <dd className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                {specs.physical_cores} physical / {specs.logical_cores} logical
                cores
              </dd>
            </div>

            <div className="rounded-md border border-border bg-muted/40 p-3">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <MemoryStickIcon className="size-3.5" aria-hidden="true" />
                System Memory
              </dt>
              <dd className="mt-1 font-mono text-sm font-medium text-foreground tabular-nums">
                {formatGib(specs.total_ram_bytes)} total
              </dd>
              <dd className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                {formatGib(specs.available_ram_bytes)} available
              </dd>
            </div>

            <div className="rounded-md border border-border bg-muted/40 p-3">
              <dt className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>GPU Accelerator</span>
                <Badge variant={specs.gpu_name ? "secondary" : "outline"}>
                  {specs.gpu_name ? "Detected" : "Not detected"}
                </Badge>
              </dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {specs.gpu_name ?? "Not detected"}
              </dd>
              <dd className="mt-0.5 font-mono text-xs text-muted-foreground tabular-nums">
                {specs.gpu_name
                  ? specs.gpu_vram_bytes
                    ? `Approx. ${formatGib(specs.gpu_vram_bytes)} VRAM`
                    : "Shared / unknown VRAM"
                  : "CPU fallback active"}
              </dd>
            </div>

            <div className="rounded-md border border-border bg-muted/40 p-3">
              <dt className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
                <span>NPU Accelerator</span>
                <Badge variant={specs.npu_available ? "secondary" : "outline"}>
                  {specs.npu_available ? "Detected" : "Not detected"}
                </Badge>
              </dt>
              <dd className="mt-1 text-sm font-medium text-foreground">
                {specs.npu_name ?? "Not detected"}
              </dd>
              <dd className="mt-0.5 text-xs text-muted-foreground">
                {specs.npu_available
                  ? "Available as LiteRT-LM backend"
                  : "No neural accelerator detected"}
              </dd>
            </div>
          </dl>
        ) : null}
      </CardContent>
    </Card>
  )
}
