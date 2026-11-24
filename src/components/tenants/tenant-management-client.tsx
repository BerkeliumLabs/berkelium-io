"use client";

import * as React from "react";
import { Building2, Pencil, Plus, Trash2, Users } from "lucide-react";
import { useTenant } from "@/components/tenant-provider";
import type { TenantSummary } from "@/lib/active-tenant";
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
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export interface SimpleUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

interface TenantMember {
  id: string;
  tenantId: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
}

interface TenantManagementClientProps {
  initialTenants: TenantSummary[];
  allUsers: SimpleUser[];
}

export function TenantManagementClient({
  initialTenants,
  allUsers,
}: TenantManagementClientProps) {
  const { refreshTenants } = useTenant();
  const [tenants, setTenants] = React.useState<TenantSummary[]>(initialTenants);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [createName, setCreateName] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [createError, setCreateError] = React.useState<string | null>(null);

  const [renameTarget, setRenameTarget] = React.useState<TenantSummary | null>(
    null,
  );
  const [renameValue, setRenameValue] = React.useState("");
  const [renaming, setRenaming] = React.useState(false);
  const [renameError, setRenameError] = React.useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = React.useState<TenantSummary | null>(
    null,
  );
  const [deleting, setDeleting] = React.useState(false);

  const [membersTarget, setMembersTarget] =
    React.useState<TenantSummary | null>(null);
  const [members, setMembers] = React.useState<TenantMember[]>([]);
  const [loadingMembers, setLoadingMembers] = React.useState(false);
  const [selectedUserId, setSelectedUserId] = React.useState("");
  const [memberSubmitting, setMemberSubmitting] = React.useState(false);
  const [memberError, setMemberError] = React.useState<string | null>(null);

  async function handleCreateTenant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setCreating(true);

    try {
      const response = await fetch("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: createName }),
      });
      const data = (await response.json()) as {
        tenant?: TenantSummary;
        error?: string;
      };
      if (!response.ok || !data.tenant) {
        setCreateError(data.error ?? "Unable to create tenant.");
        return;
      }
      setTenants((prev) => [...prev, data.tenant!]);
      setStatusMessage(`Created tenant "${data.tenant.name}".`);
      setCreateName("");
      setCreateOpen(false);
      await refreshTenants();
    } catch {
      setCreateError("Network error while creating tenant.");
    } finally {
      setCreating(false);
    }
  }

  async function handleRenameTenant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameTarget) return;
    setRenameError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setRenaming(true);

    try {
      const response = await fetch(`/api/tenants/${renameTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: renameValue }),
      });
      const data = (await response.json()) as {
        tenant?: TenantSummary;
        error?: string;
      };
      if (!response.ok || !data.tenant) {
        setRenameError(data.error ?? "Unable to rename tenant.");
        return;
      }
      setTenants((prev) =>
        prev.map((t) => (t.id === renameTarget.id ? data.tenant! : t)),
      );
      setStatusMessage(`Renamed tenant to "${data.tenant.name}".`);
      setRenameTarget(null);
      await refreshTenants();
    } catch {
      setRenameError("Network error while renaming tenant.");
    } finally {
      setRenaming(false);
    }
  }

  async function handleDeleteTenant() {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/tenants/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = (await response.json()) as {
        deleted?: boolean;
        error?: string;
      };
      if (!response.ok) {
        setErrorMessage(data.error ?? "Unable to delete tenant.");
        return;
      }
      setTenants((prev) => prev.filter((t) => t.id !== deleteTarget.id));
      setStatusMessage(`Deleted tenant "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await refreshTenants();
    } catch {
      setErrorMessage("Network error while deleting tenant.");
    } finally {
      setDeleting(false);
    }
  }

  async function openMembersDialog(tenant: TenantSummary) {
    setMembersTarget(tenant);
    setMembers([]);
    setMemberError(null);
    setSelectedUserId("");
    setLoadingMembers(true);

    try {
      const response = await fetch(`/api/tenants/${tenant.id}/members`, {
        cache: "no-store",
      });
      const data = (await response.json()) as {
        members?: TenantMember[];
        error?: string;
      };
      if (!response.ok || !data.members) {
        setMemberError(data.error ?? "Failed to load members.");
        return;
      }
      setMembers(data.members);
    } catch {
      setMemberError("Network error while loading members.");
    } finally {
      setLoadingMembers(false);
    }
  }

  const availableUsers = React.useMemo(() => {
    const memberUserIds = new Set(members.map((m) => m.userId));
    return allUsers.filter((u) => !memberUserIds.has(u.id));
  }, [allUsers, members]);

  async function handleAddMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!membersTarget || !selectedUserId) return;
    setMemberError(null);
    setMemberSubmitting(true);

    try {
      const response = await fetch(
        `/api/tenants/${membersTarget.id}/members`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: selectedUserId }),
        },
      );
      const data = (await response.json()) as {
        members?: TenantMember[];
        error?: string;
      };
      if (!response.ok || !data.members) {
        setMemberError(data.error ?? "Unable to add member.");
        return;
      }
      setMembers(data.members);
      setSelectedUserId("");
    } catch {
      setMemberError("Network error while adding member.");
    } finally {
      setMemberSubmitting(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!membersTarget) return;
    setMemberError(null);

    try {
      const response = await fetch(
        `/api/tenants/${membersTarget.id}/members?userId=${encodeURIComponent(userId)}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as {
        removed?: boolean;
        error?: string;
      };
      if (!response.ok) {
        setMemberError(data.error ?? "Unable to remove member.");
        return;
      }
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
    } catch {
      setMemberError("Network error while removing member.");
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tenants</h1>
          <p className="text-sm text-muted-foreground">
            Create and manage tenant workspaces and user memberships.
          </p>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              Create tenant
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create tenant</DialogTitle>
              <DialogDescription>
                Add a new tenant workspace for isolating API keys.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateTenant} className="space-y-4">
              <Field>
                <FieldLabel htmlFor="admin-create-tenant-name">
                  Tenant name
                </FieldLabel>
                <Input
                  id="admin-create-tenant-name"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="e.g. Acme Research"
                  minLength={2}
                  maxLength={64}
                  required
                />
              </Field>
              {createError ? (
                <p
                  role="alert"
                  aria-live="polite"
                  className="text-sm text-destructive"
                >
                  {createError}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Creating..." : "Create tenant"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border bg-muted/50 px-4 py-2 text-sm text-foreground"
        >
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-4" aria-hidden="true" />
            All tenants
          </CardTitle>
          <CardDescription>
            The Default tenant is available to every authenticated user and
            cannot be deleted.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <caption className="sr-only">Platform tenants</caption>
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Name
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Slug
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Type
                  </th>
                  <th scope="col" className="py-2.5 pr-4 font-medium">
                    Created
                  </th>
                  <th scope="col" className="py-2.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {tenants.map((tenant) => (
                  <tr key={tenant.id} className="border-b last:border-b-0">
                    <td className="py-3 pr-4 font-medium">{tenant.name}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                      {tenant.slug}
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {tenant.isDefault ? "Default" : "Custom"}
                    </td>
                    <td className="py-3 pr-4 text-muted-foreground">
                      {new Date(tenant.createdAt).toLocaleDateString()}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {!tenant.isDefault ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Manage members for ${tenant.name}`}
                            onClick={() => void openMembersDialog(tenant)}
                          >
                            <Users className="size-4" aria-hidden="true" />
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Rename tenant ${tenant.name}`}
                          onClick={() => {
                            setRenameTarget(tenant);
                            setRenameValue(tenant.name);
                            setRenameError(null);
                          }}
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Button>
                        {!tenant.isDefault ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete tenant ${tenant.name}`}
                            onClick={() => setDeleteTarget(tenant)}
                          >
                            <Trash2
                              className="size-4 text-destructive"
                              aria-hidden="true"
                            />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(renameTarget)}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename tenant</DialogTitle>
            <DialogDescription>
              Update the display name for {renameTarget?.name}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRenameTenant} className="space-y-4">
            <Field>
              <FieldLabel htmlFor="rename-tenant-name">Tenant name</FieldLabel>
              <Input
                id="rename-tenant-name"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                minLength={2}
                maxLength={64}
                required
              />
            </Field>
            {renameError ? (
              <p
                role="alert"
                aria-live="polite"
                className="text-sm text-destructive"
              >
                {renameError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={renaming}>
                {renaming ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete tenant</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>
              ? All API keys and memberships for this tenant will be permanently
              removed.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleting}
              onClick={handleDeleteTenant}
            >
              {deleting ? "Deleting..." : "Delete tenant"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(membersTarget)}
        onOpenChange={(open) => {
          if (!open) setMembersTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Members — {membersTarget?.name}</DialogTitle>
            <DialogDescription>
              Assign developer accounts to give them access to this tenant in
              TeamSwitcher. Admins and superadmins can access all tenants.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddMember} className="flex items-end gap-2">
            <div className="flex-1">
              <Field>
                <FieldLabel htmlFor="add-member-select">Add user</FieldLabel>
                <select
                  id="add-member-select"
                  value={selectedUserId}
                  onChange={(e) => setSelectedUserId(e.target.value)}
                  className="border-input bg-background ring-offset-background focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  <option value="">Select a user...</option>
                  {availableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Button
              type="submit"
              disabled={!selectedUserId || memberSubmitting}
            >
              {memberSubmitting ? "Adding..." : "Add"}
            </Button>
          </form>

          {memberError ? (
            <p
              role="alert"
              aria-live="polite"
              className="text-sm text-destructive"
            >
              {memberError}
            </p>
          ) : null}

          <div className="max-h-60 overflow-y-auto">
            {loadingMembers ? (
              <p className="text-sm text-muted-foreground">
                Loading members...
              </p>
            ) : members.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No explicit members assigned yet.
              </p>
            ) : (
              <ul className="divide-y text-sm">
                {members.map((member) => (
                  <li
                    key={member.id}
                    className="flex items-center justify-between py-2"
                  >
                    <div>
                      <p className="font-medium">{member.userName}</p>
                      <p className="text-xs text-muted-foreground">
                        {member.userEmail} · {member.userRole}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${member.userName} from ${membersTarget?.name}`}
                      onClick={() => void handleRemoveMember(member.userId)}
                    >
                      <Trash2
                        className="size-4 text-destructive"
                        aria-hidden="true"
                      />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setMembersTarget(null)}
            >
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
