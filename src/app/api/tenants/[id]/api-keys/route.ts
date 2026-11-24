import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  createApiKeyForTenant,
  listApiKeysForTenant,
} from "@/db/api-keys-repo";
import { canUserAccessTenant, getTenantById } from "@/db/tenants-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.API_KEYS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  const allowed = await canUserAccessTenant(session.user.id, actorRole, id);
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const apiKeys = await listApiKeysForTenant(id);
  return NextResponse.json({ apiKeys });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.API_KEYS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  const allowed = await canUserAccessTenant(session.user.id, actorRole, id);
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { name?: string; expiresAt?: string | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const name = body.name?.trim() ?? "";
  if (name.length < 1 || name.length > 64) {
    return NextResponse.json(
      { error: "API key name must be between 1 and 64 characters." },
      { status: 400 },
    );
  }

  let expiresAt: Date | null = null;
  if (body.expiresAt) {
    const parsed = new Date(body.expiresAt);
    if (Number.isNaN(parsed.getTime())) {
      return NextResponse.json(
        { error: "Invalid expiration date." },
        { status: 400 },
      );
    }
    if (parsed.getTime() <= Date.now()) {
      return NextResponse.json(
        { error: "Expiration date must be in the future." },
        { status: 400 },
      );
    }
    expiresAt = parsed;
  }

  const created = await createApiKeyForTenant({
    tenantId: id,
    createdByUserId: session.user.id,
    name,
    expiresAt,
  });

  return NextResponse.json(
    {
      apiKey: created.record,
      plaintextKey: created.plaintextKey,
    },
    { status: 201 },
  );
}
