import { AlertTriangleIcon, InfoIcon, RotateCwIcon } from "lucide-react"

import { SettingsServerForm } from "@/components/settings-server-form"
import { SettingsSpecsCard } from "@/components/settings-specs-card"
import { SettingsTokenField } from "@/components/settings-token-field"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useProxyStatus } from "@/hooks/use-proxy-status"
import { useSettings } from "@/hooks/use-settings"

export function SettingsPage() {
  const { proxyStatus } = useProxyStatus()
  const {
    specs,
    limits,
    settings,
    clampedNotices,
    corruptRecovered,
    tokenStatus,
    loadingSpecs,
    specsError,
    saving,
    saveError,
    restartRequired,
    restarting,
    statusMessage,
    engineOrigin,
    externalKillNotice,
    refreshSpecs,
    saveSettings,
    applyPortChanges,
    checkPortAvailable,
    restartEngine,
    saveToken,
    clearToken,
  } = useSettings()

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 lg:p-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">
          Hardware &amp; Engine Settings
        </h2>
        <p className="text-sm text-muted-foreground">
          Inspect detected compute hardware and configure LiteRT-LM runtime
          limits.
        </p>
      </div>

      <div role="status" className="sr-only">
        {statusMessage ?? ""}
      </div>

      {corruptRecovered && (
        <Alert variant="destructive" role="alert">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Corrupt settings file recovered</AlertTitle>
          <AlertDescription>
            The previous <span className="font-mono">settings.json</span> could
            not be parsed and was backed up to{" "}
            <span className="font-mono">settings.json.bak</span>. Hardware
            defaults are loaded below.
          </AlertDescription>
        </Alert>
      )}

      {clampedNotices.length > 0 && (
        <Alert role="status">
          <InfoIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Settings adjusted to hardware limits</AlertTitle>
          <AlertDescription>
            <ul className="mt-1 list-disc pl-4 text-xs">
              {clampedNotices.map((item) => (
                <li key={item.field}>
                  <span className="font-mono">{item.field}</span> clamped from{" "}
                  <span className="font-mono">{item.previous}</span> to{" "}
                  <span className="font-mono">{item.clamped_to}</span> (
                  {item.reason})
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {proxyStatus.state === "Error" && (
        <Alert variant="destructive" role="alert">
          <AlertTriangleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Proxy Port Conflict</AlertTitle>
          <AlertDescription>
            {proxyStatus.error ??
              `Proxy failed to bind on port ${proxyStatus.port}. Choose a different Proxy Port below and apply.`}
          </AlertDescription>
        </Alert>
      )}

      {restartRequired && (
        <Alert role="status">
          <InfoIcon className="size-4" aria-hidden="true" />
          <AlertTitle>Restart Server to Apply</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Startup-resolved LiteRT-LM configuration changed while the managed
              engine is running.
            </span>
            <Button
              type="button"
              size="sm"
              onClick={() => void restartEngine()}
              disabled={restarting}
            >
              <RotateCwIcon
                className={`mr-1.5 size-3.5 ${restarting ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {restarting ? "Restarting..." : "Restart Server to Apply"}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <SettingsSpecsCard
        specs={specs}
        loading={loadingSpecs}
        error={specsError}
        onRefresh={refreshSpecs}
      />

      {settings && limits && (
        <SettingsServerForm
          settings={settings}
          limits={limits}
          saving={saving}
          saveError={saveError}
          engineOrigin={engineOrigin}
          externalKillNotice={externalKillNotice}
          onSave={saveSettings}
          onApplyPortChanges={applyPortChanges}
          onCheckPortAvailable={checkPortAvailable}
        />
      )}

      <SettingsTokenField
        status={tokenStatus}
        onSaveToken={saveToken}
        onClearToken={clearToken}
      />
    </div>
  )
}
