"""Unit tests for BetterAuth JWT verification and extensible permissions."""

from __future__ import annotations

from collections.abc import Callable
from datetime import timedelta

import pytest
from fastapi import HTTPException

from backend.app.config import Settings
from backend.app.core.auth import JWKSVerifier
from backend.app.core.permissions import Permission, Role, get_permissions_for_role, has_permission


def test_role_permissions_hierarchy() -> None:
    assert has_permission(Role.SUPERADMIN.value, Permission.USERS_CREATE_ADMIN)
    assert has_permission(Role.SUPERADMIN.value, Permission.USERS_DELETE_ADMIN)
    assert has_permission(Role.SUPERADMIN.value, Permission.MODELS_MANAGE)

    assert has_permission(Role.ADMIN.value, Permission.USERS_CREATE_DEVELOPER)
    assert has_permission(Role.ADMIN.value, Permission.USERS_DELETE_DEVELOPER)
    assert has_permission(Role.ADMIN.value, Permission.MODELS_MANAGE)
    assert not has_permission(Role.ADMIN.value, Permission.USERS_CREATE_ADMIN)
    assert not has_permission(Role.ADMIN.value, Permission.USERS_DELETE_ADMIN)

    assert not has_permission(Role.DEVELOPER.value, Permission.MODELS_MANAGE)
    assert not has_permission(Role.DEVELOPER.value, Permission.USERS_READ)
    assert get_permissions_for_role("unknown-role") == frozenset()


def test_jwks_verifier_accepts_valid_token(
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    verifier = JWKSVerifier(Settings())
    token = make_jwt_token(user_id="u-1", role="admin", email="a@example.com")
    user = verifier.verify(token)
    assert user.id == "u-1"
    assert user.role == "admin"
    assert user.email == "a@example.com"


def test_jwks_verifier_rejects_expired_and_wrong_issuer(
    mock_jwks: None,
    make_jwt_token: Callable[..., str],
) -> None:
    verifier = JWKSVerifier(Settings())

    expired = make_jwt_token(expires_delta=timedelta(seconds=-10))
    with pytest.raises(HTTPException) as exc_expired:
        verifier.verify(expired)
    assert exc_expired.value.status_code == 401

    wrong_iss = make_jwt_token(issuer="https://evil.example.com")
    with pytest.raises(HTTPException) as exc_iss:
        verifier.verify(wrong_iss)
    assert exc_iss.value.status_code == 401
