"""Extensible role-to-permission registry for FastAPI platform endpoints."""

from __future__ import annotations

from enum import Enum


class Role(str, Enum):
    """Supported platform user roles."""

    SUPERADMIN = "superadmin"
    ADMIN = "admin"
    DEVELOPER = "developer"


class Permission(str, Enum):
    """Granular platform capabilities mapped to roles."""

    USERS_READ = "users:read"
    USERS_CREATE_DEVELOPER = "users:create:developer"
    USERS_CREATE_ADMIN = "users:create:admin"
    USERS_DELETE_DEVELOPER = "users:delete:developer"
    USERS_DELETE_ADMIN = "users:delete:admin"
    MODELS_MANAGE = "models:manage"


ROLE_PERMISSIONS: dict[Role, frozenset[Permission]] = {
    Role.SUPERADMIN: frozenset(
        {
            Permission.USERS_READ,
            Permission.USERS_CREATE_DEVELOPER,
            Permission.USERS_CREATE_ADMIN,
            Permission.USERS_DELETE_DEVELOPER,
            Permission.USERS_DELETE_ADMIN,
            Permission.MODELS_MANAGE,
        }
    ),
    Role.ADMIN: frozenset(
        {
            Permission.USERS_READ,
            Permission.USERS_CREATE_DEVELOPER,
            Permission.USERS_DELETE_DEVELOPER,
            Permission.MODELS_MANAGE,
        }
    ),
    Role.DEVELOPER: frozenset({Permission.MODELS_MANAGE}),
}


def get_permissions_for_role(role: str | None) -> frozenset[Permission]:
    """Return the permission set granted to ``role`` (empty if unknown)."""
    if not role:
        return frozenset()
    try:
        parsed = Role(role)
    except ValueError:
        return frozenset()
    return ROLE_PERMISSIONS.get(parsed, frozenset())


def has_permission(role: str | None, permission: Permission) -> bool:
    """Return ``True`` when ``role`` grants ``permission``."""
    return permission in get_permissions_for_role(role)
