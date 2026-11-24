import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function SettingsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fsettings");
  }

  const actorRole = (session.user as { role?: string }).role ?? "developer";
  if (!hasPermission(actorRole, PERMISSIONS.MODELS_MANAGE)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-semibold">Access Denied</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Only administrators can manage global platform settings.
        </p>
      </main>
    );
  }

  return <SettingsClient />;
}
