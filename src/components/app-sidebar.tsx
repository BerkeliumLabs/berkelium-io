"use client";

import * as React from "react";
import {
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  ChevronRight,
  Frame,
  KeyRound,
  LayoutDashboard,
  Map,
  PieChart,
  Settings2,
  SquareTerminal,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

import { NavMain } from "@/components/nav-main";
import { NavProjects } from "@/components/nav-projects";
import { NavUser } from "@/components/nav-user";
import { TeamSwitcher } from "@/components/team-switcher";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
} from "@/components/ui/sidebar";

const data = {
  user: {
    name: "shadcn",
    email: "m@example.com",
    avatar: "/avatars/shadcn.jpg",
  },
  navMain: [
    {
      title: "Playground",
      url: "#",
      icon: SquareTerminal,
      isActive: true,
      items: [
        {
          title: "History",
          url: "#",
        },
        {
          title: "Starred",
          url: "#",
        },
        {
          title: "Settings",
          url: "#",
        },
      ],
    },
    {
      title: "Models",
      url: "#",
      icon: Bot,
      items: [
        {
          title: "Genesis",
          url: "#",
        },
        {
          title: "Explorer",
          url: "#",
        },
        {
          title: "Quantum",
          url: "#",
        },
      ],
    },
    {
      title: "Documentation",
      url: "#",
      icon: BookOpen,
      items: [
        {
          title: "Introduction",
          url: "#",
        },
        {
          title: "Get Started",
          url: "#",
        },
        {
          title: "Tutorials",
          url: "#",
        },
        {
          title: "Changelog",
          url: "#",
        },
      ],
    },
    {
      title: "Settings",
      url: "#",
      icon: Settings2,
      items: [
        {
          title: "General",
          url: "#",
        },
        {
          title: "Team",
          url: "#",
        },
        {
          title: "Billing",
          url: "#",
        },
        {
          title: "Limits",
          url: "#",
        },
      ],
    },
  ],
  projects: [
    {
      name: "Design Engineering",
      url: "#",
      icon: Frame,
    },
    {
      name: "Sales & Marketing",
      url: "#",
      icon: PieChart,
    },
    {
      name: "Travel",
      url: "#",
    icon: Map,
    },
  ],
};

interface AppSidebarProps extends React.ComponentProps<typeof Sidebar> {
  user?: {
    name: string;
    email: string;
    role?: string;
    avatar?: string;
  };
}

export function AppSidebar({ user, ...props }: AppSidebarProps) {
  const pathname = usePathname();
  const canManageUsers = hasPermission(user?.role, PERMISSIONS.USERS_READ);
  const canManageTenants = hasPermission(user?.role, PERMISSIONS.TENANTS_MANAGE);
  const canManageModels = hasPermission(user?.role, PERMISSIONS.MODELS_MANAGE);
  const canManageApiKeys = hasPermission(
    user?.role,
    PERMISSIONS.API_KEYS_MANAGE,
  );

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <TeamSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip="Dashboard"
                isActive={pathname === "/"}
              >
                <Link
                  href="/"
                  aria-current={pathname === "/" ? "page" : undefined}
                >
                  <LayoutDashboard aria-hidden="true" />
                  <span>Dashboard</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <NavMain items={data.navMain} />
        {canManageApiKeys ? (
          <SidebarGroup>
            <SidebarGroupLabel>Platform</SidebarGroupLabel>
            <SidebarMenu>
              <Collapsible
                asChild
                defaultOpen={pathname.startsWith("/analytics")}
                className="group/collapsible"
              >
                <SidebarMenuItem>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton
                      tooltip="Analytics"
                      isActive={pathname.startsWith("/analytics")}
                    >
                      <BarChart3 aria-hidden="true" />
                      <span>Analytics</span>
                      <ChevronRight
                        aria-hidden="true"
                        className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
                      />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton
                          asChild
                          isActive={pathname === "/analytics/models"}
                        >
                          <Link
                            href="/analytics/models"
                            aria-current={
                              pathname === "/analytics/models"
                                ? "page"
                                : undefined
                            }
                          >
                            <span>By Model</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                      <SidebarMenuSubItem>
                        <SidebarMenuSubButton
                          asChild
                          isActive={pathname === "/analytics/tenants"}
                        >
                          <Link
                            href="/analytics/tenants"
                            aria-current={
                              pathname === "/analytics/tenants"
                                ? "page"
                                : undefined
                            }
                          >
                            <span>By Tenant</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </SidebarMenuItem>
              </Collapsible>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  tooltip="API Keys"
                  isActive={pathname === "/api-keys"}
                >
                  <Link
                    href="/api-keys"
                    aria-current={pathname === "/api-keys" ? "page" : undefined}
                  >
                    <KeyRound aria-hidden="true" />
                    <span>API Keys</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
        ) : null}
        <NavProjects projects={data.projects} />
        {canManageUsers || canManageTenants || canManageModels ? (
          <SidebarGroup>
            <SidebarGroupLabel>Administration</SidebarGroupLabel>
            <SidebarMenu>
              {canManageModels ? (
                <>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      tooltip="Model Downloads"
                      isActive={pathname === "/models"}
                    >
                      <Link
                        href="/models"
                        aria-current={
                          pathname === "/models" ? "page" : undefined
                        }
                      >
                        <Bot aria-hidden="true" />
                        <span>Models</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      asChild
                      tooltip="Global Settings"
                      isActive={pathname === "/settings"}
                    >
                      <Link
                        href="/settings"
                        aria-current={
                          pathname === "/settings" ? "page" : undefined
                        }
                      >
                        <Settings2 aria-hidden="true" />
                        <span>Settings</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </>
              ) : null}
              {canManageUsers ? (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    tooltip="User Management"
                    isActive={pathname === "/users"}
                  >
                    <Link
                      href="/users"
                      aria-current={pathname === "/users" ? "page" : undefined}
                    >
                      <Users aria-hidden="true" />
                      <span>Users</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ) : null}
              {canManageTenants ? (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    tooltip="Tenant Management"
                    isActive={pathname === "/tenants"}
                  >
                    <Link
                      href="/tenants"
                      aria-current={pathname === "/tenants" ? "page" : undefined}
                    >
                      <Building2 aria-hidden="true" />
                      <span>Tenants</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ) : null}
            </SidebarMenu>
          </SidebarGroup>
        ) : null}
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user ?? data.user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
