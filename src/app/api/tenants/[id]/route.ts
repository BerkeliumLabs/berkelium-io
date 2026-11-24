import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  deleteTenant,
  findTenantBySlug,
  getTenantById,
  slugifyTenantName,
  updateTenant,
} from "@/db/tenants-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const existing = await getTenantById(id);
  if (!existing) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  let body: { name?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const name = body.name?.trim() ?? "";
  if (name.length < 2 || name.length > 64) {
    return NextResponse.json(
      { error: "Tenant name must be between 2 and 64 characters." },
      { status: 400 },
    );
  }

  const slug = existing.isDefault ? existing.slug : slugifyTenantName(name);
  if (!slug) {
    return NextResponse.json(
      { error: "Tenant name must contain alphanumeric characters." },
      { status: 400 },
    );
  }

  if (!existing.isDefault) {
    const conflict = await findTenantBySlug(slug);
    if (conflict && conflict.id !== id) {
      return NextResponse.json(
        { error: "Another tenant with this name or slug already exists." },
        { status: 409 },
      );
    }
  }

  const updated = await updateTenant({ id, name, slug });
  return NextResponse.json({ tenant: updated });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const outcome = await deleteTenant(id);
  if (outcome === "not_found") {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }
  if (outcome === "is_default") {
    return NextResponse.json(
      { error: "The Default tenant cannot be deleted." },
      { status: 400 },
    );
  }

  return NextResponse.json({ deleted: true });
}
