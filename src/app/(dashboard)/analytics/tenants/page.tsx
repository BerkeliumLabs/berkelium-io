import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { TenantsAnalyticsClient } from "@/components/analytics/tenants-analytics-client";
import { auth } from "@/lib/auth";

export default async function TenantsAnalyticsPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fanalytics%2Ftenants");
  }

  const role = (session.user as { role?: string }).role ?? "developer";
  const isAdmin = role === "admin" || role === "superadmin";

  return <TenantsAnalyticsClient isAdmin={isAdmin} />;
}
