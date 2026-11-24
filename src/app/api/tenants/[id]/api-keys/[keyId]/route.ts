import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { revokeApiKeyForTenant } from "@/db/api-keys-repo";
import { canUserAccessTenant, getTenantById } from "@/db/tenants-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string; keyId: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.API_KEYS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id, keyId } = await context.params;
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  const allowed = await canUserAccessTenant(session.user.id, actorRole, id);
  if (!allowed) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const revoked = await revokeApiKeyForTenant(id, keyId);
  if (!revoked) {
    return NextResponse.json(
      { error: "API key not found or already revoked." },
      { status: 404 },
    );
  }

  return NextResponse.json({ revoked: true });
}
