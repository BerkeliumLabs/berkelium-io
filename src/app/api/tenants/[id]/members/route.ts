import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  addTenantMember,
  getTenantById,
  listTenantMembers,
  removeTenantMember,
} from "@/db/tenants-repo";
import { findUserById } from "@/db/users-repo";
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
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  const members = await listTenantMembers(id);
  return NextResponse.json({ members });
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
  if (!hasPermission(actorRole, PERMISSIONS.TENANTS_MANAGE)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await context.params;
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  let body: { userId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const userId = body.userId?.trim() ?? "";
  if (!userId) {
    return NextResponse.json({ error: "userId is required." }, { status: 400 });
  }

  const targetUser = await findUserById(userId);
  if (!targetUser) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  await addTenantMember(id, userId);
  const members = await listTenantMembers(id);
  return NextResponse.json({ members }, { status: 201 });
}

export async function DELETE(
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
  const tenantRecord = await getTenantById(id);
  if (!tenantRecord) {
    return NextResponse.json({ error: "Tenant not found." }, { status: 404 });
  }

  const { searchParams } = new URL(request.url);
  const userId = searchParams.get("userId")?.trim() ?? "";
  if (!userId) {
    return NextResponse.json(
      { error: "userId query parameter is required." },
      { status: 400 },
    );
  }

  const removed = await removeTenantMember(id, userId);
  if (!removed) {
    return NextResponse.json(
      { error: "Membership not found." },
      { status: 404 },
    );
  }

  return NextResponse.json({ removed: true });
}
