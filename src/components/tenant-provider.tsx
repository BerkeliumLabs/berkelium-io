"use client";

import * as React from "react";
import {
  ACTIVE_TENANT_COOKIE,
  resolveActiveTenant,
  type TenantSummary,
} from "@/lib/active-tenant";

interface TenantContextValue {
  tenants: TenantSummary[];
  activeTenant: TenantSummary | null;
  canManageTenants: boolean;
  setActiveTenant: (tenantId: string) => void;
  addTenant: (tenant: TenantSummary) => void;
  refreshTenants: () => Promise<void>;
}

const TenantContext = React.createContext<TenantContextValue | null>(null);

interface TenantProviderProps {
  initialTenants: TenantSummary[];
  initialActiveTenantId?: string | null;
  canManageTenants: boolean;
  children: React.ReactNode;
}

function persistActiveTenantCookie(tenantId: string) {
  document.cookie = `${ACTIVE_TENANT_COOKIE}=${encodeURIComponent(tenantId)}; path=/; max-age=31536000; samesite=lax`;
}

export function TenantProvider({
  initialTenants,
  initialActiveTenantId,
  canManageTenants,
  children,
}: TenantProviderProps) {
  const [tenants, setTenants] = React.useState<TenantSummary[]>(initialTenants);
  const [activeTenantId, setActiveTenantId] = React.useState<string | null>(
    () =>
      resolveActiveTenant(initialTenants, initialActiveTenantId)?.id ?? null,
  );
  const [announcement, setAnnouncement] = React.useState("");

  const activeTenant = React.useMemo(
    () => resolveActiveTenant(tenants, activeTenantId),
    [tenants, activeTenantId],
  );

  React.useEffect(() => {
    if (activeTenant && activeTenant.id !== activeTenantId) {
      persistActiveTenantCookie(activeTenant.id);
    }
  }, [activeTenant, activeTenantId]);

  const setActiveTenant = React.useCallback(
    (tenantId: string) => {
      const target = tenants.find((t) => t.id === tenantId);
      if (!target) {
        return;
      }
      setActiveTenantId(target.id);
      persistActiveTenantCookie(target.id);
      setAnnouncement(`Switched active tenant to ${target.name}`);
    },
    [tenants],
  );

  const addTenant = React.useCallback((tenant: TenantSummary) => {
    setTenants((prev) => [...prev, tenant]);
    setActiveTenantId(tenant.id);
    persistActiveTenantCookie(tenant.id);
    setAnnouncement(`Created and switched to tenant ${tenant.name}`);
  }, []);

  const refreshTenants = React.useCallback(async () => {
    const response = await fetch("/api/tenants", { cache: "no-store" });
    if (!response.ok) {
      return;
    }
    const data = (await response.json()) as { tenants?: TenantSummary[] };
    if (Array.isArray(data.tenants)) {
      setTenants(data.tenants);
    }
  }, []);

  const value = React.useMemo<TenantContextValue>(
    () => ({
      tenants,
      activeTenant,
      canManageTenants,
      setActiveTenant,
      addTenant,
      refreshTenants,
    }),
    [
      tenants,
      activeTenant,
      canManageTenants,
      setActiveTenant,
      addTenant,
      refreshTenants,
    ],
  );

  return (
    <TenantContext.Provider value={value}>
      {children}
      <div className="sr-only" aria-live="polite" role="status">
        {announcement}
      </div>
    </TenantContext.Provider>
  );
}

export function useTenant(): TenantContextValue {
  const ctx = React.useContext(TenantContext);
  if (!ctx) {
    throw new Error("useTenant must be used within a TenantProvider.");
  }
  return ctx;
}
