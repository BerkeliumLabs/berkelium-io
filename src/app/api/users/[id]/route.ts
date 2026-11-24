import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { deleteUserById, findUserById } from "@/db/users-repo";
import { auth } from "@/lib/auth";
import { canDeleteRole, isValidRole } from "@/lib/permissions";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  if (id === session.user.id) {
    return NextResponse.json(
      { error: "You cannot delete your own account." },
      { status: 400 },
    );
  }

  const target = await findUserById(id);
  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  if (target.role === "superadmin") {
    return NextResponse.json(
      { error: "The superadmin account cannot be deleted." },
      { status: 403 },
    );
  }

  const actorRole = (session.user as { role?: string }).role;
  if (!isValidRole(target.role) || !canDeleteRole(actorRole, target.role)) {
    return NextResponse.json(
      { error: `You do not have permission to delete '${target.role}' users.` },
      { status: 403 },
    );
  }

  await deleteUserById(id);
  return NextResponse.json({ deleted: true, id });
}
