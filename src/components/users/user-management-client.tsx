"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  canDeleteRole,
  getAssignableRoles,
  isValidRole,
  type Role,
} from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

interface UserManagementClientProps {
  initialUsers: ManagedUser[];
  currentUserId: string;
  actorRole: string;
}

export function UserManagementClient({
  initialUsers,
  currentUserId,
  actorRole,
}: UserManagementClientProps) {
  const [users, setUsers] = React.useState<ManagedUser[]>(initialUsers);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const [addOpen, setAddOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const assignableRoles = React.useMemo(
    () => getAssignableRoles(actorRole),
    [actorRole],
  );
  const [role, setRole] = React.useState<Role>(
    assignableRoles[assignableRoles.length - 1] ?? "developer",
  );
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<ManagedUser | null>(
    null,
  );
  const [deleting, setDeleting] = React.useState(false);

  async function handleCreateUser(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, role }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFormError(data.error || "Failed to create user.");
        setSubmitting(false);
        return;
      }

      const created: ManagedUser = {
        ...data.user,
        createdAt: data.user.createdAt ?? new Date().toISOString(),
      };
      setUsers((prev) => [...prev, created]);
      setStatusMessage(`Added ${created.email} (${created.role}).`);
      setName("");
      setEmail("");
      setPassword("");
      setAddOpen(false);
    } catch {
      setFormError("Unable to create user right now.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteUser() {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/users/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await response.json();
      if (!response.ok) {
        setErrorMessage(data.error || "Failed to delete user.");
        setDeleting(false);
        setDeleteTarget(null);
        return;
      }

      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      setStatusMessage(`Removed ${deleteTarget.email}.`);
      setDeleteTarget(null);
    } catch {
      setErrorMessage("Unable to delete user right now.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            User Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage platform accounts and role assignments.
          </p>
        </div>

        {assignableRoles.length > 0 ? (
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="size-4" aria-hidden="true" />
                Add User
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Platform User</DialogTitle>
                <DialogDescription>
                  Create a new account with email and initial password.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateUser} noValidate>
                <FieldGroup>
                  {formError ? (
                    <div
                      role="alert"
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                    >
                      {formError}
                    </div>
                  ) : null}
                  <Field>
                    <FieldLabel htmlFor="new-user-name">Name</FieldLabel>
                    <Input
                      id="new-user-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Jane Doe"
                      disabled={submitting}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="new-user-email">Email</FieldLabel>
                    <Input
                      id="new-user-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="jane@berkelium.local"
                      disabled={submitting}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="new-user-password">
                      Initial Password
                    </FieldLabel>
                    <Input
                      id="new-user-password"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      disabled={submitting}
                      required
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="new-user-role">Role</FieldLabel>
                    <select
                      id="new-user-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as Role)}
                      disabled={submitting}
                      className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-2 focus-visible:outline-transparent"
                    >
                      {assignableRoles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </Field>
                </FieldGroup>
                <DialogFooter className="mt-6">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setAddOpen(false)}
                    disabled={submitting}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitting}>
                    {submitting ? "Creating..." : "Create User"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border bg-muted/50 px-3 py-2 text-sm"
        >
          {statusMessage}
        </div>
      ) : null}
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Users</CardTitle>
          <CardDescription>
            {users.length} {users.length === 1 ? "account" : "accounts"} registered
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Name
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Email
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Role
                  </th>
                  <th scope="col" className="py-2.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const canDelete =
                    u.id !== currentUserId &&
                    u.role !== "superadmin" &&
                    isValidRole(u.role) &&
                    canDeleteRole(actorRole, u.role);

                  return (
                    <tr key={u.id} className="border-b last:border-b-0">
                      <td className="py-3 pr-4 font-medium">
                        {u.name}
                        {u.id === currentUserId ? (
                          <span className="ml-2 text-xs text-muted-foreground">
                            (you)
                          </span>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {u.email}
                      </td>
                      <td className="py-3 pr-4 capitalize">{u.role}</td>
                      <td className="py-3 text-right">
                        {canDelete ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${u.name}`}
                            onClick={() => setDeleteTarget(u)}
                          >
                            <Trash2
                              className="size-4 text-destructive"
                              aria-hidden="true"
                            />
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Protected
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete User</DialogTitle>
            <DialogDescription>
              Are you sure you want to remove{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.email}
              </span>
              ? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeleteUser}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
