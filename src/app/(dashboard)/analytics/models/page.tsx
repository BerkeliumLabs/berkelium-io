import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ModelsAnalyticsClient } from "@/components/analytics/models-analytics-client";
import { auth } from "@/lib/auth";

export default async function ModelsAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ model?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login?callbackUrl=%2Fanalytics%2Fmodels");
  }

  const resolvedParams = await searchParams;
  return <ModelsAnalyticsClient initialModelId={resolvedParams.model} />;
}
