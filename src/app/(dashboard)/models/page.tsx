import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { ModelDownloadsClient } from "@/components/models/model-downloads-client";

export default async function ModelsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fmodels");
  }

  const actorRole = (session.user as { role?: string }).role ?? "developer";
  if (!hasPermission(actorRole, PERMISSIONS.MODELS_MANAGE)) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <h1 className="text-xl font-semibold">Access Denied</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Only administrators can manage global model downloads.
        </p>
      </main>
    );
  }

  return <ModelDownloadsClient />;
}
