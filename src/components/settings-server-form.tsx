import { useEffect, useRef, useState } from "react"
import { AlertTriangleIcon, InfoIcon, RotateCcwIcon, SaveIcon } from "lucide-react"

import type {
  AppSettings,
  ApplyPortChangesResult,
  ConfigLimits,
  ExternalKillOutcome,
} from "@/hooks/use-settings"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Slider } from "@/components/ui/slider"

interface SettingsServerFormProps {
  settings: AppSettings
  limits: ConfigLimits
  saving: boolean
  saveError: string | null
  engineOrigin?: string
  externalKillNotice?: ExternalKillOutcome | null
  onSave: (next: AppSettings) => Promise<void>
  onApplyPortChanges: (next: AppSettings) => Promise<ApplyPortChangesResult>
  onCheckPortAvailable: (
    field: "proxy_port" | "internal_serve_port",
    port: number
  ) => Promise<boolean>
}

interface ValidationErrors {
  proxy_port?: string
  internal_serve_port?: string
  max_num_tokens?: string
  max_output_tokens?: string
  threads?: string
}

export function SettingsServerForm({
  settings,
  limits,
  saving,
  saveError,
  engineOrigin = "none",
  externalKillNotice = null,
  onSave,
  onApplyPortChanges,
  onCheckPortAvailable,
}: SettingsServerFormProps) {
  const [draft, setDraft] = useState<AppSettings>(settings)
  const [errors, setErrors] = useState<ValidationErrors>({})
  const [confirmOpen, setConfirmOpen] = useState(false)
  const proxyInputRef = useRef<HTMLInputElement>(null)
  const internalInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setDraft(settings)
    setErrors({})
  }, [settings])

  const backendCeiling =
    limits.per_backend[draft.backend]?.max_num_tokens ?? limits.max_num_tokens

  const validateDraft = (next: AppSettings): ValidationErrors => {
    const nextErrors: ValidationErrors = {}
    if (next.proxy_port < 1024 || next.proxy_port > 65535) {
      nextErrors.proxy_port = "Port must be between 1024 and 65535."
    }
    if (next.internal_serve_port < 1024 || next.internal_serve_port > 65535) {
      nextErrors.internal_serve_port = "Port must be between 1024 and 65535."
    } else if (next.internal_serve_port === next.proxy_port) {
      nextErrors.internal_serve_port =
        "Internal serve port must differ from proxy port."
    }
    if (next.max_num_tokens < 256 || next.max_num_tokens > backendCeiling) {
      nextErrors.max_num_tokens = `Must be between 256 and ${backendCeiling}.`
    }
    if (
      next.max_output_tokens < 64 ||
      next.max_output_tokens > next.max_num_tokens
    ) {
      nextErrors.max_output_tokens = `Must be between 64 and ${next.max_num_tokens}.`
    }
    if (next.threads < 1 || next.threads > limits.threads) {
      nextErrors.threads = `Must be between 1 and ${limits.threads}.`
    }
    return nextErrors
  }

  const handleBackendChange = (value: string) => {
    const nextCeiling =
      limits.per_backend[value]?.max_num_tokens ?? limits.max_num_tokens
    const clampedNum = Math.min(draft.max_num_tokens, nextCeiling)
    const clampedOut = Math.min(draft.max_output_tokens, clampedNum)
    setDraft((prev) => ({
      ...prev,
      backend: value,
      max_num_tokens: clampedNum,
      max_output_tokens: clampedOut,
    }))
  }

  const handlePortBlur = async (
    field: "proxy_port" | "internal_serve_port",
    port: number
  ) => {
    if (port < 1024 || port > 65535) return
    if (draft.proxy_port === draft.internal_serve_port) return
    const available = await onCheckPortAvailable(field, port)
    setErrors((prev) => {
      const next = { ...prev }
      if (!available) {
        next[field] = `Port ${port} is already in use.`
      } else if (next[field]?.includes("already in use")) {
        delete next[field]
      }
      return next
    })
  }

  const proxyPortChanged = draft.proxy_port !== settings.proxy_port
  const internalPortChanged =
    draft.internal_serve_port !== settings.internal_serve_port
  const portsChanged = proxyPortChanged || internalPortChanged

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const nextErrors = validateDraft(draft)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.proxy_port) proxyInputRef.current?.focus()
      else if (nextErrors.internal_serve_port) internalInputRef.current?.focus()
      return
    }
    if (portsChanged) {
      setConfirmOpen(true)
      return
    }
    await onSave(draft)
  }

  const handleConfirmApplyPorts = async () => {
    setConfirmOpen(false)
    try {
      await onApplyPortChanges(draft)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.startsWith("proxy_port:")) {
        const clean = msg.replace(/^proxy_port:\s*/, "")
        setErrors((prev) => ({ ...prev, proxy_port: clean }))
        proxyInputRef.current?.focus()
      } else if (msg.startsWith("internal_serve_port:")) {
        const clean = msg.replace(/^internal_serve_port:\s*/, "")
        setErrors((prev) => ({ ...prev, internal_serve_port: clean }))
        internalInputRef.current?.focus()
      }
    }
  }

  const handleReset = () => {
    setDraft(settings)
    setErrors({})
  }

  const gpuAvailable = limits.backends.includes("gpu")
  const npuAvailable = limits.backends.includes("npu")

  return (
    <form onSubmit={(e) => void handleSubmit(e)} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>LiteRT-LM Server &amp; Runtime Configuration</CardTitle>
          <CardDescription>
            Values are bounded by detected hardware and synced to{" "}
            <span className="font-mono">config.json</span>.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {saveError && (
            <Alert variant="destructive" role="alert">
              <AlertTriangleIcon className="size-4" aria-hidden="true" />
              <AlertTitle>Unable to save settings</AlertTitle>
              <AlertDescription>{saveError}</AlertDescription>
            </Alert>
          )}

          {externalKillNotice?.outcome === "failed" && (
            <Alert variant="destructive" role="alert">
              <AlertTriangleIcon className="size-4" aria-hidden="true" />
              <AlertTitle>Previous External Engine Left Running</AlertTitle>
              <AlertDescription>{externalKillNotice.reason}</AlertDescription>
            </Alert>
          )}

          {externalKillNotice?.outcome === "killed" && (
            <Alert role="status">
              <InfoIcon className="size-4" aria-hidden="true" />
              <AlertTitle>External Engine Stopped</AlertTitle>
              <AlertDescription>
                Stopped external <span className="font-mono">litert-lm</span>{" "}
                process (PID {externalKillNotice.pid}) on port{" "}
                <span className="font-mono tabular-nums">
                  {externalKillNotice.old_port}
                </span>{" "}
                before switching ports.
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="backend-select">Compute Backend</Label>
              <Select value={draft.backend} onValueChange={handleBackendChange}>
                <SelectTrigger
                  id="backend-select"
                  className="w-full"
                  aria-describedby="backend-help"
                >
                  <SelectValue placeholder="Select backend" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cpu">CPU (Always available)</SelectItem>
                  <SelectItem value="gpu" disabled={!gpuAvailable}>
                    GPU {gpuAvailable ? "(Detected)" : "(Not detected)"}
                  </SelectItem>
                  <SelectItem value="npu" disabled={!npuAvailable}>
                    NPU {npuAvailable ? "(Detected)" : "(Not detected)"}
                  </SelectItem>
                </SelectContent>
              </Select>
              <p id="backend-help" className="text-xs text-muted-foreground">
                Unavailable accelerators are disabled based on hardware probe.
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="threads-input">CPU Threads</Label>
              <div className="flex items-center gap-3">
                <Slider
                  aria-label="CPU Threads"
                  min={1}
                  max={limits.threads}
                  step={1}
                  value={[draft.threads]}
                  onValueChange={([v]) =>
                    setDraft((prev) => ({ ...prev, threads: v }))
                  }
                  className="flex-1"
                />
                <Input
                  id="threads-input"
                  type="number"
                  min={1}
                  max={limits.threads}
                  value={draft.threads}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      threads: Number(e.target.value) || 1,
                    }))
                  }
                  aria-describedby="threads-help"
                  aria-invalid={Boolean(errors.threads)}
                  className="w-20 font-mono tabular-nums"
                />
              </div>
              <p id="threads-help" className="text-xs text-muted-foreground">
                Allowed range: 1 to {limits.threads} logical cores.
              </p>
              {errors.threads && (
                <p role="alert" className="text-xs text-destructive">
                  {errors.threads}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="max-num-tokens-input">Max Context Tokens</Label>
              <div className="flex items-center gap-3">
                <Slider
                  aria-label="Max Context Tokens"
                  min={256}
                  max={backendCeiling}
                  step={256}
                  value={[draft.max_num_tokens]}
                  onValueChange={([v]) =>
                    setDraft((prev) => ({
                      ...prev,
                      max_num_tokens: v,
                      max_output_tokens: Math.min(prev.max_output_tokens, v),
                    }))
                  }
                  className="flex-1"
                />
                <Input
                  id="max-num-tokens-input"
                  type="number"
                  min={256}
                  max={backendCeiling}
                  step={256}
                  value={draft.max_num_tokens}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      max_num_tokens: Number(e.target.value) || 256,
                    }))
                  }
                  aria-describedby="max-num-tokens-help"
                  aria-invalid={Boolean(errors.max_num_tokens)}
                  className="w-24 font-mono tabular-nums"
                />
              </div>
              <p
                id="max-num-tokens-help"
                className="text-xs text-muted-foreground"
              >
                Max {backendCeiling.toLocaleString()} for {draft.backend} on
                this machine.
              </p>
              {errors.max_num_tokens && (
                <p role="alert" className="text-xs text-destructive">
                  {errors.max_num_tokens}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="max-output-tokens-input">Max Output Tokens</Label>
              <div className="flex items-center gap-3">
                <Slider
                  aria-label="Max Output Tokens"
                  min={64}
                  max={draft.max_num_tokens}
                  step={64}
                  value={[draft.max_output_tokens]}
                  onValueChange={([v]) =>
                    setDraft((prev) => ({ ...prev, max_output_tokens: v }))
                  }
                  className="flex-1"
                />
                <Input
                  id="max-output-tokens-input"
                  type="number"
                  min={64}
                  max={draft.max_num_tokens}
                  step={64}
                  value={draft.max_output_tokens}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      max_output_tokens: Number(e.target.value) || 64,
                    }))
                  }
                  aria-describedby="max-output-tokens-help"
                  aria-invalid={Boolean(errors.max_output_tokens)}
                  className="w-24 font-mono tabular-nums"
                />
              </div>
              <p
                id="max-output-tokens-help"
                className="text-xs text-muted-foreground"
              >
                Bounded by Max Context Tokens (64 to{" "}
                {draft.max_num_tokens.toLocaleString()}).
              </p>
              {errors.max_output_tokens && (
                <p role="alert" className="text-xs text-destructive">
                  {errors.max_output_tokens}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="proxy-port-input">Proxy Port</Label>
              <Input
                ref={proxyInputRef}
                id="proxy-port-input"
                type="number"
                min={1024}
                max={65535}
                value={draft.proxy_port}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    proxy_port: Number(e.target.value) || 0,
                  }))
                }
                onBlur={() => void handlePortBlur("proxy_port", draft.proxy_port)}
                aria-describedby={
                  errors.proxy_port
                    ? "proxy-port-help proxy-port-error"
                    : "proxy-port-help"
                }
                aria-invalid={Boolean(errors.proxy_port)}
                className="font-mono tabular-nums"
              />
              <p id="proxy-port-help" className="text-xs text-muted-foreground">
                Local OpenAI proxy listener (default 9379).
              </p>
              {errors.proxy_port && (
                <p
                  id="proxy-port-error"
                  role="alert"
                  className="flex items-center gap-1 text-xs text-destructive"
                >
                  <AlertTriangleIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.proxy_port}</span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="internal-port-input">Internal Serve Port</Label>
              <Input
                ref={internalInputRef}
                id="internal-port-input"
                type="number"
                min={1024}
                max={65535}
                value={draft.internal_serve_port}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    internal_serve_port: Number(e.target.value) || 0,
                  }))
                }
                onBlur={() =>
                  void handlePortBlur(
                    "internal_serve_port",
                    draft.internal_serve_port
                  )
                }
                aria-describedby={
                  errors.internal_serve_port
                    ? "internal-port-help internal-port-error"
                    : "internal-port-help"
                }
                aria-invalid={Boolean(errors.internal_serve_port)}
                className="font-mono tabular-nums"
              />
              <p
                id="internal-port-help"
                className="text-xs text-muted-foreground"
              >
                Upstream <span className="font-mono">litert-lm serve</span>{" "}
                port (default 19379).
              </p>
              {errors.internal_serve_port && (
                <p
                  id="internal-port-error"
                  role="alert"
                  className="flex items-center gap-1 text-xs text-destructive"
                >
                  <AlertTriangleIcon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{errors.internal_serve_port}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-md border border-border p-3">
            <Checkbox
              id="mtp-checkbox"
              checked={draft.mtp_enabled}
              onCheckedChange={(checked) =>
                setDraft((prev) => ({
                  ...prev,
                  mtp_enabled: checked === true,
                }))
              }
            />
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="mtp-checkbox" className="cursor-pointer">
                Enable Speculative Decoding (MTP)
              </Label>
              <p className="text-xs text-muted-foreground">
                Sets <span className="font-mono">enable_speculative_decoding</span>{" "}
                in <span className="font-mono">config.json</span> for supported
                models.
              </p>
            </div>
          </div>
        </CardContent>

        <CardFooter className="justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleReset}
            disabled={saving}
          >
            <RotateCcwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Reset
          </Button>
          <Button type="submit" disabled={saving}>
            <SaveIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            {saving
              ? "Saving..."
              : portsChanged
                ? "Apply Port Changes & Save"
                : "Save Configuration"}
          </Button>
        </CardFooter>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply Port Changes?</AlertDialogTitle>
            <AlertDialogDescription className="flex flex-col gap-2">
              <span>
                Saving these ports will immediately restart the affected local
                services:
              </span>
              <ul className="list-disc pl-5 text-sm">
                {proxyPortChanged && (
                  <li>
                    Reverse Proxy will rebind from port{" "}
                    <span className="font-mono tabular-nums">
                      {settings.proxy_port}
                    </span>{" "}
                    to{" "}
                    <span className="font-mono tabular-nums">
                      {draft.proxy_port}
                    </span>
                    .
                  </li>
                )}
                {internalPortChanged && (
                  <li>
                    LiteRT-LM engine will switch from port{" "}
                    <span className="font-mono tabular-nums">
                      {settings.internal_serve_port}
                    </span>{" "}
                    to{" "}
                    <span className="font-mono tabular-nums">
                      {draft.internal_serve_port}
                    </span>
                    .
                  </li>
                )}
              </ul>
              {internalPortChanged && engineOrigin === "external" && (
                <span className="font-medium text-foreground">
                  Warning: The externally attached litert-lm process on port{" "}
                  {settings.internal_serve_port} will be stopped before
                  re-attaching or starting on port {draft.internal_serve_port}.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleConfirmApplyPorts()}>
              Apply &amp; Restart
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
