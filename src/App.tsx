import { useCallback, useEffect, useState } from "react"
import type { CSSProperties } from "react"
import dashboardData from "@/app/dashboard/data.json"
import { PagePlaceholder } from "@/components/page-placeholder"
import { AppSidebar } from "@/components/app-sidebar"
import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DataTable } from "@/components/data-table"
import { ThemeProvider } from "@/components/theme-provider"
import { SectionCards } from "@/components/section-cards"
import { SiteHeader } from "@/components/site-header"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname)
  const page = pages[pathname] ?? pages["/"]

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
        <SidebarProvider
          style={
            {
              "--sidebar-width": "calc(var(--spacing) * 72)",
              "--header-height": "calc(var(--spacing) * 12)",
            } as CSSProperties
          }
        >
          <AppSidebar currentPath={pathname} onNavigate={navigate} />
          <SidebarInset>
            <SiteHeader pageTitle={page.title} />
            <div className="flex flex-1 flex-col">
              <div className="@container/main flex flex-1 flex-col gap-2">
                {pathname === "/" || !pages[pathname] ? (
                  <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
                    <SectionCards />
                    <div className="px-4 lg:px-6">
                      <ChartAreaInteractive />
                    </div>
                    <DataTable data={dashboardData} />
                  </div>
                ) : (
                  <PagePlaceholder title={page.title} description={page.description} />
                )}
              </div>
            </div>
          </SidebarInset>
        </SidebarProvider>
      </TooltipProvider>
    </ThemeProvider>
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
  "/settings": {
    title: "Settings",
    description: "Manage your workspace preferences.",
  },
  "/chat": {
    title: "Chat",
    description: "Start a conversation with your models.",
  },
  "/embeddings": {
    title: "Embeddings",
    description: "Explore and manage your embeddings.",
  },
}

export default App
