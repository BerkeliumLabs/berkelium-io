export const ROLES = ["superadmin", "admin", "developer"] as const;

export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  USERS_READ: "users:read",
  USERS_CREATE_DEVELOPER: "users:create:developer",
  USERS_CREATE_ADMIN: "users:create:admin",
  USERS_DELETE_DEVELOPER: "users:delete:developer",
  USERS_DELETE_ADMIN: "users:delete:admin",
  MODELS_MANAGE: "models:manage",
  TENANTS_MANAGE: "tenants:manage",
  API_KEYS_MANAGE: "api_keys:manage",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  superadmin: new Set<Permission>([
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_CREATE_DEVELOPER,
    PERMISSIONS.USERS_CREATE_ADMIN,
    PERMISSIONS.USERS_DELETE_DEVELOPER,
    PERMISSIONS.USERS_DELETE_ADMIN,
    PERMISSIONS.MODELS_MANAGE,
    PERMISSIONS.TENANTS_MANAGE,
    PERMISSIONS.API_KEYS_MANAGE,
  ]),
  admin: new Set<Permission>([
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_CREATE_DEVELOPER,
    PERMISSIONS.USERS_DELETE_DEVELOPER,
    PERMISSIONS.MODELS_MANAGE,
    PERMISSIONS.TENANTS_MANAGE,
    PERMISSIONS.API_KEYS_MANAGE,
  ]),
  developer: new Set<Permission>([
    PERMISSIONS.MODELS_MANAGE,
    PERMISSIONS.API_KEYS_MANAGE,
  ]),
};

export function isValidRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function getPermissionsForRole(role: string | null | undefined): ReadonlySet<Permission> {
  if (!isValidRole(role)) {
    return new Set<Permission>();
  }
  return ROLE_PERMISSIONS[role];
}

export function hasPermission(
  role: string | null | undefined,
  permission: Permission,
): boolean {
  return getPermissionsForRole(role).has(permission);
}

export function canCreateRole(actorRole: string | null | undefined, targetRole: Role): boolean {
  if (targetRole === "superadmin") return false;
  if (targetRole === "admin") {
    return hasPermission(actorRole, PERMISSIONS.USERS_CREATE_ADMIN);
  }
  return hasPermission(actorRole, PERMISSIONS.USERS_CREATE_DEVELOPER);
}

export function canDeleteRole(actorRole: string | null | undefined, targetRole: Role): boolean {
  if (targetRole === "superadmin") return false;
  if (targetRole === "admin") {
    return hasPermission(actorRole, PERMISSIONS.USERS_DELETE_ADMIN);
  }
  return hasPermission(actorRole, PERMISSIONS.USERS_DELETE_DEVELOPER);
}

export function getAssignableRoles(actorRole: string | null | undefined): Role[] {
  return (["admin", "developer"] as const).filter((r) => canCreateRole(actorRole, r));
}
