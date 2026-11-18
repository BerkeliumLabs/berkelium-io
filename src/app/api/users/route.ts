import { headers } from "next/headers";
import { NextResponse } from "next/server";
import {
  createCredentialUser,
  findUserByEmail,
  listUsers,
} from "@/db/users-repo";
import { auth } from "@/lib/auth";
import {
  canCreateRole,
  hasPermission,
  isValidRole,
  PERMISSIONS,
} from "@/lib/permissions";

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.USERS_READ)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const users = await listUsers();
  return NextResponse.json({ users });
}

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!hasPermission(actorRole, PERMISSIONS.USERS_READ)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { name?: string; email?: string; password?: string; role?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const name = body.name?.trim() ?? "";
  const email = body.email?.trim().toLowerCase() ?? "";
  const password = body.password ?? "";
  const role = body.role ?? "developer";

  if (!name || !email || !email.includes("@")) {
    return NextResponse.json(
      { error: "Valid name and email are required." },
      { status: 400 },
    );
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters." },
      { status: 400 },
    );
  }
  if (!isValidRole(role)) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }
  if (role === "superadmin") {
    return NextResponse.json(
      { error: "Cannot create another superadmin account." },
      { status: 403 },
    );
  }
  if (!canCreateRole(actorRole, role)) {
    return NextResponse.json(
      { error: `You do not have permission to create '${role}' users.` },
      { status: 403 },
    );
  }

  const existing = await findUserByEmail(email);
  if (existing) {
    return NextResponse.json(
      { error: "A user with this email already exists." },
      { status: 409 },
    );
  }

  const created = await createCredentialUser({ name, email, password, role });
  return NextResponse.json({ user: created }, { status: 201 });
}
