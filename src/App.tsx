import { useCallback, useEffect, useState } from "react"
import type { CSSProperties } from "react"
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  BoxIcon,
  Loader2Icon,
  RotateCcwIcon,
} from "lucide-react"
import dashboardData from "@/app/dashboard/data.json"
import { AppSidebar } from "@/components/app-sidebar"
import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DataTable } from "@/components/data-table"
import { EnvironmentBootstrapper } from "@/components/env-bootstrapper"
import { ModelGateEmptyState } from "@/components/model-gate-empty-state"
import { PagePlaceholder } from "@/components/page-placeholder"
import { SectionCards } from "@/components/section-cards"
import { SiteHeader } from "@/components/site-header"
import { ModelsPage } from "@/pages/models"
import { LogsPage } from "@/pages/logs"
import { SettingsPage } from "@/pages/settings"
import { ThemeProvider } from "@/components/theme-provider"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { ModelsProvider, useModels } from "@/hooks/use-models"
import { usePrerequisites } from "@/hooks/use-prerequisites"
import type { EngineStatus } from "@/lib/tauri-commands"

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const page = pages[pathname] ?? pages["/"]
  const prereqs = usePrerequisites()

  const navigate = useCallback((path: string) => {
    if (path === window.location.pathname) return
    window.history.pushState({}, "", path)
    setPathname(path)
  }, [])

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname)
    window.addEventListener("popstate", handlePopState)
    return () => window.removeEventListener("popstate", handlePopState)
  }, [])

  return (
    <ThemeProvider defaultTheme="system" storageKey="vite-ui-theme">
      <TooltipProvider>
        {prereqs.phase !== "unlocked" ? (
          <EnvironmentBootstrapper
            phase={prereqs.phase}
            tiers={prereqs.tiers}
            logs={prereqs.logs}
            failure={prereqs.failure}
            consentDialogOpen={prereqs.consentDialogOpen}
            onApproveConsent={prereqs.approveUvConsent}
            onDeclineConsent={prereqs.declineUvConsent}
            onRetry={prereqs.retryFailedTier}
            onRecheck={prereqs.recheckPrerequisites}
          />
        ) : (
          <ModelsProvider engineState={prereqs.engineStatus?.state}>
            <AppWorkspace
              pathname={pathname}
              page={page}
              engineStatus={prereqs.engineStatus}
              onRetryEngine={prereqs.retryEngine}
              onNavigate={navigate}
            />
          </ModelsProvider>
        )}
        <Toaster />
      </TooltipProvider>
    </ThemeProvider>
  )
}

interface AppWorkspaceProps {
  pathname: string
  page: { title: string; description: string }
  engineStatus: EngineStatus | null
  onRetryEngine: () => void
  onNavigate: (path: string) => void
}

function AppWorkspace({
  pathname,
  page,
  engineStatus,
  onRetryEngine,
  onNavigate,
}: AppWorkspaceProps) {
  const modelsState = useModels()
  const showEmptyModelBanner = modelsState.isEmpty && pathname !== "/models"

  return (
    <SidebarProvider
      style={
        {
          "--sidebar-width": "calc(var(--spacing) * 72)",
          "--header-height": "calc(var(--spacing) * 12)",
        } as CSSProperties
      }
    >
      <AppSidebar currentPath={pathname} onNavigate={onNavigate} />
      <SidebarInset>
        <SiteHeader pageTitle={page.title} />
        <div className="flex flex-1 flex-col">
          <div className="@container/main flex flex-1 flex-col gap-2">
            {engineStatus?.state === "Starting" && (
              <div className="px-4 pt-4 lg:px-6">
                <Alert role="status">
                  <Loader2Icon
                    className="size-4 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                  <AlertTitle>Starting LiteRT-LM engine</AlertTitle>
                  <AlertDescription>
                    Connecting to{" "}
                    <span className="font-mono">
                      127.0.0.1:{engineStatus.port}
                    </span>
                    ...
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {engineStatus?.state === "Error" && (
              <div className="px-4 pt-4 lg:px-6">
                <Alert variant="destructive" role="alert">
                  <AlertTriangleIcon className="size-4" aria-hidden="true" />
                  <AlertTitle>LiteRT-LM engine unavailable</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {engineStatus.error ??
                        "Unable to reach or start litert-lm serve."}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={onRetryEngine}
                    >
                      <RotateCcwIcon
                        className="mr-1.5 size-3.5"
                        aria-hidden="true"
                      />
                      Retry Engine
                    </Button>
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {showEmptyModelBanner && (
              <div className="px-4 pt-4 lg:px-6">
                <Alert role="status">
                  <BoxIcon className="size-4" aria-hidden="true" />
                  <AlertTitle>No local models installed</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Pull a model from Hugging Face or import a{" "}
                      <code className="font-mono text-xs">.litertlm</code> file
                      to use Chat and Embeddings.
                    </span>
                    <Button size="sm" onClick={() => onNavigate("/models")}>
                      Go to Models
                      <ArrowRightIcon
                        className="ml-1.5 size-3.5"
                        aria-hidden="true"
                      />
                    </Button>
                  </AlertDescription>
                </Alert>
              </div>
            )}

            {pathname === "/" || !pages[pathname] ? (
              <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
                <SectionCards />
                <div className="px-4 lg:px-6">
                  <ChartAreaInteractive />
                </div>
                <DataTable data={dashboardData} />
              </div>
            ) : pathname === "/models" ? (
              <ModelsPage onNavigate={onNavigate} />
            ) : pathname === "/logs" ? (
              <LogsPage engineState={engineStatus?.state} />
            ) : pathname === "/settings" ? (
              <SettingsPage />
            ) : pathname === "/chat" && modelsState.isEmpty ? (
              <ModelGateEmptyState
                title="Install a chat model to start"
                description="No local LiteRT-LM models were found. Pull or import a model before starting a conversation."
                recommendedModelId="litert-community/gemma-4-E2B-it-litert-lm"
                onNavigateModels={() => onNavigate("/models")}
              />
            ) : pathname === "/embeddings" && modelsState.isEmpty ? (
              <ModelGateEmptyState
                title="Install an embedding model to start"
                description="No local LiteRT-LM models were found. Pull an embedding-capable model such as EmbeddingGemma 2 before generating vectors."
                recommendedModelId="litert-community/embeddinggemma-2-740m-litert-lm"
                onNavigateModels={() => onNavigate("/models")}
              />
            ) : (
              <PagePlaceholder
                title={page.title}
                description={page.description}
              />
            )}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

const pages: Record<string, { title: string; description: string }> = {
  "/": {
    title: "Dashboard",
    description: "An overview of your workspace.",
  },
  "/models": {
    title: "Models",
    description: "Browse and manage your models.",
  },
  "/analytics": {
    title: "Analytics",
    description: "Explore insights and activity across your workspace.",
  },
  "/logs": {
    title: "Logs",
    description: "Stream and inspect verbose LiteRT-LM CLI output.",
  },
  "/settings": {
    title: "Settings",
    description: "Configure your application preferences.",
  },
  "/chat": {
    title: "Chat",
    description: "Start a conversation with your models.",
  },
  "/embeddings": {
    title: "Embeddings",
    description: "Generate and inspect vector embeddings.",
  },
}

export default App
