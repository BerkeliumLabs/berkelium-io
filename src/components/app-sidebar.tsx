import * as React from "react"

import { NavDocuments } from "@/components/nav-documents"
import { NavMain } from "@/components/nav-main"
import { NavSecondary } from "@/components/nav-secondary"
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import {
  ChartNoAxesCombinedIcon,
  CircleHelpIcon,
  LayoutDashboardIcon,
  MessageSquareTextIcon,
  NetworkIcon,
  Settings2Icon,
  TerminalIcon,
  WorkflowIcon,
} from "lucide-react"

const data = {
  navMain: [
    {
      title: "Dashboard",
      url: "/",
      icon: <LayoutDashboardIcon />,
    },
    {
      title: "Models",
      url: "/models",
      icon: <WorkflowIcon />,
    },
    {
      title: "Analytics",
      url: "/analytics",
      icon: <ChartNoAxesCombinedIcon />,
    },
    {
      title: "Logs",
      url: "/logs",
      icon: <TerminalIcon />,
    },
  ],
  navSecondary: [
    {
      title: "Settings",
      url: "/settings",
      icon: <Settings2Icon />,
    },
    {
      title: "Get Help",
      url: "https://berkelium.io",
      icon: <CircleHelpIcon />,
      target: "_blank",
    },
  ],
  documents: [
    {
      name: "Chat",
      url: "/chat",
      icon: <MessageSquareTextIcon />,
    },
    {
      name: "Embeddings",
      url: "/embeddings",
      icon: <NetworkIcon />,
    },
  ],
}

export function AppSidebar({
  currentPath,
  onNavigate,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  currentPath: string
  onNavigate: (path: string) => void
}) {
  return (
    <Sidebar collapsible="offcanvas" variant="inset" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              asChild
              className="data-[slot=sidebar-menu-button]:p-1.5!"
            >
              <a
                href="/"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate("/")
                }}
              >
                <img
                  src="/berkelium-labs-logo.png"
                  alt=""
                  className="size-5 object-contain"
                />
                <span className="text-base font-semibold">Berkelium IO</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain
          items={data.navMain}
          currentPath={currentPath}
          onNavigate={onNavigate}
        />
        <NavDocuments
          items={data.documents}
          currentPath={currentPath}
          onNavigate={onNavigate}
        />
        <NavSecondary
          items={data.navSecondary}
          currentPath={currentPath}
          onNavigate={onNavigate}
          className="mt-auto"
        />
      </SidebarContent>
    </Sidebar>
  )
}
