import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { listAccessibleTenantsForUser } from "@/db/tenants-repo";
import { ACTIVE_TENANT_COOKIE, type TenantSummary } from "@/lib/active-tenant";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { NavActions } from "@/components/nav-actions";
import { AppSidebar } from "@/components/app-sidebar";
import { TenantProvider } from "@/components/tenant-provider";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect("/login");
  }

  const sessionUser = {
    name: session.user.name,
    email: session.user.email,
    role: (session.user as { role?: string }).role ?? "developer",
    avatar: session.user.image ?? undefined,
  };

  const [accessibleTenants, cookieStore] = await Promise.all([
    listAccessibleTenantsForUser(session.user.id, sessionUser.role),
    cookies(),
  ]);

  const initialTenants: TenantSummary[] = accessibleTenants.map((tenant) => ({
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    isDefault: tenant.isDefault,
    createdAt: tenant.createdAt.toISOString(),
  }));

  const preferredTenantId =
    cookieStore.get(ACTIVE_TENANT_COOKIE)?.value ?? null;
  const canManageTenants = hasPermission(
    sessionUser.role,
    PERMISSIONS.TENANTS_MANAGE,
  );

  return (
    <TenantProvider
      initialTenants={initialTenants}
      initialActiveTenantId={preferredTenantId}
      canManageTenants={canManageTenants}
    >
      <SidebarProvider>
        <AppSidebar user={sessionUser} />
        <SidebarInset>
          <header className="flex h-16 shrink-0 items-center gap-2 transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-12">
            <div className="flex flex-1 items-center gap-2 px-3">
              <SidebarTrigger className="-ml-1" />
              <Separator
                orientation="vertical"
                className="mr-2 data-[orientation=vertical]:h-4"
              />
              <Breadcrumb>
                <BreadcrumbList>
                  <BreadcrumbItem className="hidden md:block">
                    <BreadcrumbLink href="/">Berkelium</BreadcrumbLink>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator className="hidden md:block" />
                  <BreadcrumbItem>
                    <BreadcrumbPage>Platform</BreadcrumbPage>
                  </BreadcrumbItem>
                </BreadcrumbList>
              </Breadcrumb>
            </div>
            <div className="ml-auto px-3">
              <NavActions />
            </div>
          </header>
          {children}
        </SidebarInset>
      </SidebarProvider>
    </TenantProvider>
  );
}
