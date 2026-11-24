import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { listAccessibleTenantsForUser } from "@/db/tenants-repo";
import { auth } from "@/lib/auth";
import { getInternalApiSecret } from "@/lib/internal-auth";

export interface AnalyticsSessionContext {
  userId: string;
  role: string;
  allowedTenantIds: string[];
  isAdmin: boolean;
}

export function getFastApiBaseUrl(): string {
  return (
    process.env.FASTAPI_URL?.trim() ||
    process.env.NEXT_PUBLIC_API_URL?.trim() ||
    "http://127.0.0.1:8742"
  ).replace(/\/+$/, "");
}

export async function resolveAnalyticsSession(): Promise<
  | { ok: true; context: AnalyticsSessionContext }
  | { ok: false; response: NextResponse }
> {
  const session = await auth.api.getSession({
    headers: await headers(),
  });
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }

  const role = (session.user as { role?: string }).role ?? "developer";
  const isAdmin = role === "admin" || role === "superadmin";
  const tenants = await listAccessibleTenantsForUser(session.user.id, role);
  const allowedTenantIds = tenants.map((t) => t.id);

  return {
    ok: true,
    context: {
      userId: session.user.id,
      role,
      allowedTenantIds,
      isAdmin,
    },
  };
}

export async function proxyAnalyticsRequest(
  path: string,
  searchParams: URLSearchParams,
  context: AnalyticsSessionContext,
): Promise<Response> {
  const targetUrl = new URL(`${getFastApiBaseUrl()}${path}`);
  searchParams.forEach((value, key) => {
    targetUrl.searchParams.set(key, value);
  });

  return fetch(targetUrl.toString(), {
    method: "GET",
    headers: {
      "X-Internal-Secret": getInternalApiSecret(),
      "X-Analytics-User-Id": context.userId,
      "X-Analytics-User-Role": context.role,
      "X-Analytics-Allowed-Tenants": context.allowedTenantIds.join(","),
    },
    cache: "no-store",
  });
}
