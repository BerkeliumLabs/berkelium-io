import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { listAccessibleTenantsForUser } from "@/db/tenants-repo";
import { listUsers } from "@/db/users-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { TenantManagementClient } from "@/components/tenants/tenant-management-client";

export default async function TenantsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Ftenants");
  }

  const actorRole = (session.user as { role?: string }).role ?? "developer";
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-semibold">Access Denied</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You do not have permission to manage tenants.
        </p>
      </main>
    );
  }

  const [tenants, users] = await Promise.all([
    listAccessibleTenantsForUser(session.user.id, actorRole),
    listUsers(),
  ]);

  return (
    <TenantManagementClient
      initialTenants={tenants.map((t) => ({
        id: t.id,
        name: t.name,
        slug: t.slug,
        isDefault: t.isDefault,
        createdAt: t.createdAt.toISOString(),
      }))}
      allUsers={users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
      }))}
    />
  );
}
