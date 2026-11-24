import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { listUsers } from "@/db/users-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { UserManagementClient } from "@/components/users/user-management-client";

export default async function UsersPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fusers");
  }

  const actorRole = (session.user as { role?: string }).role ?? "developer";
  if (!hasPermission(actorRole, PERMISSIONS.USERS_READ)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-semibold">Access Denied</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You do not have permission to manage platform users.
        </p>
      </main>
    );
  }

  const users = await listUsers();
  const initialUsers = users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    createdAt: u.createdAt.toISOString(),
  }));

  return (
    <UserManagementClient
      initialUsers={initialUsers}
      currentUserId={session.user.id}
      actorRole={actorRole}
    />
  );
}
