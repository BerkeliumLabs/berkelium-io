import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/analytics/dashboard-client";
import { auth } from "@/lib/auth";

export default async function Home() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect("/login");
  }

  return <DashboardClient />;
}
