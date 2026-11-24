import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getFastApiBaseUrl } from "@/lib/analytics-proxy";
import { getInternalApiSecret } from "@/lib/internal-auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export interface PlatformAdminContext {
  userId: string;
  role: string;
}

export async function resolveAdminSession(): Promise<
  | { ok: true; context: PlatformAdminContext }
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
  if (!hasPermission(role, PERMISSIONS.MODELS_MANAGE)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Forbidden: administrator access required." },
        { status: 403 },
      ),
    };
  }

  return {
    ok: true,
    context: {
      userId: session.user.id,
      role,
    },
  };
}

export async function proxyPlatformRequest(
  path: string,
  context: PlatformAdminContext,
  init?: RequestInit,
): Promise<Response> {
  const targetUrl = `${getFastApiBaseUrl()}${path}`;
  const reqHeaders = new Headers(init?.headers);
  reqHeaders.set("X-Internal-Secret", getInternalApiSecret());
  reqHeaders.set("X-Platform-User-Id", context.userId);
  reqHeaders.set("X-Platform-User-Role", context.role);

  return fetch(targetUrl, {
    ...init,
    headers: reqHeaders,
    cache: "no-store",
  });
}
