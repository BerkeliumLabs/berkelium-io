import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  CircleDashedIcon,
  Loader2Icon,
  RefreshCwIcon,
  RotateCcwIcon,
  TerminalIcon,
} from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { ScrollArea } from "@/components/ui/scroll-area"
import { UvConsentDialog } from "@/components/uv-consent-dialog"
import type {
  BootstrapFailure,
  BootstrapPhase,
  TierProgress,
} from "@/hooks/use-prerequisites"

interface EnvironmentBootstrapperProps {
  phase: BootstrapPhase
  tiers: TierProgress[]
  logs: string[]
  failure: BootstrapFailure | null
  consentDialogOpen: boolean
  onApproveConsent: () => void
  onDeclineConsent: () => void
  onRetry: () => void
  onRecheck: () => void
}

function tierStatusLabel(state: TierProgress["state"]): string {
  switch (state) {
    case "done":
      return "Ready"
    case "running":
      return "Installing"
    case "failed":
      return "Failed"
    default:
      return "Pending"
  }
}

function statusAnnouncement(
  phase: BootstrapPhase,
  failure: BootstrapFailure | null
): string {
  switch (phase) {
    case "checking":
      return "Checking local runtime prerequisites."
    case "consent_required":
      return "Approval required to install uv."
    case "installing":
      return "Installing missing runtime prerequisites."
    case "failed":
      return failure
        ? `Setup paused at tier ${failure.tier}: ${failure.message}`
        : "Setup paused due to an error."
    case "unlocked":
      return "All prerequisites satisfied."
  }
}

export function EnvironmentBootstrapper({
  phase,
  tiers,
  logs,
  failure,
  consentDialogOpen,
  onApproveConsent,
  onDeclineConsent,
  onRetry,
  onRecheck,
}: EnvironmentBootstrapperProps) {
  const completedCount = tiers.filter((t) => t.state === "done").length
  const progressValue =
    phase === "checking" ? 10 : Math.round((completedCount / tiers.length) * 100)

  const headline =
    phase === "checking"
      ? "Checking local environment"
      : phase === "failed"
        ? "Environment setup needs attention"
        : "Preparing local runtime"

  return (
    <main className="flex min-h-screen w-full items-center justify-center bg-background p-4 md:p-8">
      <div className="w-full max-w-2xl space-y-4">
        <Card className="border bg-card">
          <CardHeader className="space-y-2 border-b pb-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <TerminalIcon className="size-4 text-primary" aria-hidden="true" />
                <span className="font-mono text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Berkelium IO · Runtime Gate
                </span>
              </div>
              <Badge variant="outline" className="font-mono text-xs">
                {completedCount}/{tiers.length} ready
              </Badge>
            </div>
            <CardTitle className="text-xl font-semibold tracking-tight">
              {headline}
            </CardTitle>
            <CardDescription className="max-w-[65ch]">
              LiteRT-LM requires <span className="font-mono">uv</span>, Python
              3.10+, and the <span className="font-mono">litert-lm</span> CLI
              before the local engine can start.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5 pt-5">
            {/* Standing status region for screen readers (never combined with aria-live) */}
            <div role="status" className="sr-only">
              {statusAnnouncement(phase, failure)}
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Bootstrap progress</span>
                <span className="font-mono">{progressValue}%</span>
              </div>
              <Progress
                value={progressValue}
                aria-label="Environment setup progress"
              />
            </div>

            <ol className="space-y-2" aria-label="Prerequisite tiers">
              {tiers.map((tier) => (
                <li
                  key={tier.tier}
                  className="flex items-center justify-between gap-3 rounded-lg border bg-background/60 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {tier.state === "done" ? (
                      <CheckCircle2Icon
                        className="size-4 shrink-0 text-primary"
                        aria-hidden="true"
                      />
                    ) : tier.state === "running" ? (
                      <Loader2Icon
                        className="size-4 shrink-0 animate-spin text-primary"
                        aria-hidden="true"
                      />
                    ) : tier.state === "failed" ? (
                      <AlertTriangleIcon
                        className="size-4 shrink-0 text-destructive"
                        aria-hidden="true"
                      />
                    ) : (
                      <CircleDashedIcon
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-foreground">
                        {tier.tier}. {tier.title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {tier.version ?? tier.detail}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      tier.state === "failed"
                        ? "destructive"
                        : tier.state === "done"
                          ? "secondary"
                          : "outline"
                    }
                    className="shrink-0 font-mono text-xs"
                  >
                    {tierStatusLabel(tier.state)}
                  </Badge>
                </li>
              ))}
            </ol>

            {phase === "failed" && failure && (
              <Alert variant="destructive" role="alert" className="space-y-3">
                <AlertTriangleIcon className="size-4" aria-hidden="true" />
                <AlertTitle>
                  Tier {failure.tier} failed: {failure.message}
                </AlertTitle>
                <AlertDescription className="space-y-3">
                  {failure.manualSteps.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-foreground">
                        Manual remediation steps:
                      </p>
                      <ol className="list-decimal space-y-1 pl-4 text-xs">
                        {failure.manualSteps.map((step, idx) => (
                          <li key={idx} className="font-mono break-all">
                            {step}
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {failure.logTail.length > 0 && (
                    <pre className="max-h-32 overflow-auto rounded border bg-background/80 p-2 font-mono text-xs text-foreground">
                      {failure.logTail.join("\n")}
                    </pre>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" onClick={onRetry}>
                      <RotateCcwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                      Retry
                    </Button>
                    <Button size="sm" variant="outline" onClick={onRecheck}>
                      <RefreshCwIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                      Re-check
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            <section aria-label="Installation output" className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Installer log</span>
                <span className="font-mono">{logs.length} lines</span>
              </div>
              <ScrollArea
                tabIndex={0}
                aria-label="Installer log output"
                aria-live="off"
                className="h-40 rounded-lg border bg-muted/40 p-3"
              >
                {logs.length === 0 ? (
                  <p className="font-mono text-xs text-muted-foreground">
                    {phase === "checking"
                      ? "Probing uv, Python >= 3.10, and litert-lm..."
                      : "Waiting for installer output..."}
                  </p>
                ) : (
                  <pre className="whitespace-pre-wrap break-all font-mono text-xs leading-relaxed text-foreground">
                    {logs.join("\n")}
                  </pre>
                )}
              </ScrollArea>
            </section>
          </CardContent>
        </Card>
      </div>

      <UvConsentDialog
        open={consentDialogOpen}
        onApprove={onApproveConsent}
        onDecline={onDeclineConsent}
      />
    </main>
  )
}
