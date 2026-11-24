import { NextResponse } from "next/server";
import { listApiKeysForTenant } from "@/db/api-keys-repo";
import { listAccessibleTenantsForUser } from "@/db/tenants-repo";
import {
  proxyAnalyticsRequest,
  resolveAnalyticsSession,
} from "@/lib/analytics-proxy";
import type { TenantsAnalyticsResponse } from "@/lib/analytics-types";

export async function GET(request: Request) {
  const resolved = await resolveAnalyticsSession();
  if (!resolved.ok) {
    return resolved.response;
  }

  const url = new URL(request.url);
  const requestedTenantId = url.searchParams.get("tenant_id");
  if (
    requestedTenantId &&
    !resolved.context.isAdmin &&
    !resolved.context.allowedTenantIds.includes(requestedTenantId)
  ) {
    return NextResponse.json(
      { error: "Forbidden: tenant access denied." },
      { status: 403 },
    );
  }

  try {
    const upstream = await proxyAnalyticsRequest(
      "/v1/analytics/tenants",
      url.searchParams,
      resolved.context,
    );
    if (!upstream.ok) {
      const errBody = await upstream.json().catch(() => ({ error: "Upstream error" }));
      return NextResponse.json(errBody, { status: upstream.status });
    }

    const data = (await upstream.json()) as TenantsAnalyticsResponse;

    // Enrich tenant and API key display names from local DB
    const tenants = await listAccessibleTenantsForUser(
      resolved.context.userId,
      resolved.context.role,
    );
    const tenantNameMap = new Map(tenants.map((t) => [t.id, t.name]));

    const relevantTenantIds = Array.from(
      new Set(
        [
          requestedTenantId,
          ...data.api_keys.map((k) => k.tenant_id),
          ...data.recent_requests.items.map((i) => i.tenant_id),
        ].filter((id): id is string => Boolean(id)),
      ),
    );

    const keyMetaMap = new Map<string, { name: string; keyPrefix: string }>();
    await Promise.all(
      relevantTenantIds.map(async (tid) => {
        const keys = await listApiKeysForTenant(tid).catch(() => []);
        for (const k of keys) {
          keyMetaMap.set(k.id, { name: k.name, keyPrefix: k.keyPrefix });
        }
      }),
    );

    data.api_keys = data.api_keys.map((row) => {
      const keyMeta = row.api_key_id ? keyMetaMap.get(row.api_key_id) : undefined;
      return {
        ...row,
        tenant_name: row.tenant_id ? (tenantNameMap.get(row.tenant_id) ?? row.tenant_id) : null,
        api_key_name: keyMeta?.name ?? null,
        api_key_prefix: keyMeta?.keyPrefix ?? null,
      };
    });

    data.recent_requests.items = data.recent_requests.items.map((item) => {
      const keyMeta = item.api_key_id ? keyMetaMap.get(item.api_key_id) : undefined;
      return {
        ...item,
        tenant_name: item.tenant_id ? (tenantNameMap.get(item.tenant_id) ?? item.tenant_id) : null,
        api_key_name: keyMeta?.name ?? null,
      };
    });

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to reach inference analytics backend." },
      { status: 502 },
    );
  }
}
