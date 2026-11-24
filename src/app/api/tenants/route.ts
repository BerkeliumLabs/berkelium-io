import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  createTenant,
  findTenantBySlug,
  listAccessibleTenantsForUser,
  slugifyTenantName,
} from "@/db/tenants-repo";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const role = (session.user as { role?: string }).role;
  const tenants = await listAccessibleTenantsForUser(session.user.id, role);
  return NextResponse.json({ tenants });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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

  const slug = slugifyTenantName(name);
  if (!slug) {
    return NextResponse.json(
      { error: "Tenant name must contain alphanumeric characters." },
      { status: 400 },
    );
  }

  const existing = await findTenantBySlug(slug);
  if (existing) {
    return NextResponse.json(
      { error: "A tenant with this name or slug already exists." },
      { status: 409 },
    );
  }

  const tenant = await createTenant({ name, slug });
  return NextResponse.json({ tenant }, { status: 201 });
}
