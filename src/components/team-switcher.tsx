"use client";

import * as React from "react";
import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import { useTenant } from "@/components/tenant-provider";
import type { TenantSummary } from "@/lib/active-tenant";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";

export function TeamSwitcher() {
  const { isMobile } = useSidebar();
  const {
    tenants,
    activeTenant,
    canManageTenants,
    setActiveTenant,
    addTenant,
  } = useTenant();

  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  if (!activeTenant) {
    return null;
  }

  async function handleCreateTenant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/tenants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await response.json()) as {
        tenant?: TenantSummary;
        error?: string;
      };
      if (!response.ok || !data.tenant) {
        setFormError(data.error ?? "Unable to create tenant.");
        return;
      }
      addTenant(data.tenant);
      setName("");
      setCreateOpen(false);
    } catch {
      setFormError("Network error while creating tenant.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="lg"
                aria-label={`Active tenant: ${activeTenant.name}. Switch tenant`}
                className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
              >
                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                  <Building2 className="size-4" aria-hidden="true" />
                </div>
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-medium">
                    {activeTenant.name}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {activeTenant.isDefault ? "Default tenant" : activeTenant.slug}
                  </span>
                </div>
                <ChevronsUpDown className="ml-auto" aria-hidden="true" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              className="w-(--radix-dropdown-menu-trigger-width) min-w-56 rounded-lg"
              align="start"
              side={isMobile ? "bottom" : "right"}
              sideOffset={4}
            >
              <DropdownMenuLabel className="text-muted-foreground text-xs">
                Tenants
              </DropdownMenuLabel>
              {tenants.map((tenant, index) => {
                const isSelected = tenant.id === activeTenant.id;
                return (
                  <DropdownMenuItem
                    key={tenant.id}
                    onClick={() => setActiveTenant(tenant.id)}
                    className="gap-2 p-2"
                  >
                    <div className="flex size-6 items-center justify-center rounded-md border">
                      <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                    </div>
                    <span className="flex-1 truncate">{tenant.name}</span>
                    {isSelected ? (
                      <Check className="size-4 text-primary" aria-hidden="true" />
                    ) : index < 9 ? (
                      <DropdownMenuShortcut>⌘{index + 1}</DropdownMenuShortcut>
                    ) : null}
                  </DropdownMenuItem>
                );
              })}
              {canManageTenants ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="gap-2 p-2"
                    onSelect={() => {
                      setFormError(null);
                      setCreateOpen(true);
                    }}
                  >
                    <div className="flex size-6 items-center justify-center rounded-md border bg-transparent">
                      <Plus className="size-4" aria-hidden="true" />
                    </div>
                    <div className="text-muted-foreground font-medium">
                      Create tenant
                    </div>
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create tenant</DialogTitle>
            <DialogDescription>
              Create a new tenant workspace to isolate API keys and members.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateTenant} className="space-y-4">
            <Field>
              <FieldLabel htmlFor="quick-tenant-name">Tenant name</FieldLabel>
              <Input
                id="quick-tenant-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Acme Research"
                minLength={2}
                maxLength={64}
                required
              />
            </Field>
            {formError ? (
              <p
                role="alert"
                aria-live="polite"
                className="text-sm text-destructive"
              >
                {formError}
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
              <Button type="submit" disabled={submitting}>
                {submitting ? "Creating..." : "Create tenant"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
