export const ACTIVE_TENANT_COOKIE = "berkelium_active_tenant";

export interface TenantSummary {
  id: string;
  name: string;
  slug: string;
  isDefault: boolean;
  createdAt: string;
}

/**
 * Resolve the active tenant from an accessible list and a persisted tenant ID.
 * Falls back to the Default tenant, or the first accessible tenant if none is marked default.
 */
export function resolveActiveTenant<T extends Pick<TenantSummary, "id" | "isDefault">>(
  tenants: T[],
  preferredTenantId: string | null | undefined,
): T | null {
  if (tenants.length === 0) {
    return null;
  }
  if (preferredTenantId) {
    const matched = tenants.find((tenant) => tenant.id === preferredTenantId);
    if (matched) {
      return matched;
    }
  }
  return tenants.find((tenant) => tenant.isDefault) ?? tenants[0];
}
