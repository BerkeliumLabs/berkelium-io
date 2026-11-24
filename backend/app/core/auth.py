"""BetterAuth JWT / JWKS verification and FastAPI permission dependencies."""

from __future__ import annotations

import hashlib
import hmac
import logging
import time
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any

import httpx
import jwt
from fastapi import Depends, HTTPException, Request, status
from jwt import PyJWKClient

from backend.app.config import Settings
from backend.app.core.permissions import Permission, has_permission

logger = logging.getLogger("berkelium.auth")

_ALLOWED_ALGORITHMS = ["EdDSA", "RS256", "ES256"]
_API_KEY_PREFIX = "bk_live_"


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified BetterAuth user or tenant API key principal."""

    id: str
    email: str
    name: str
    role: str
    tenant_id: str | None = None
    auth_method: str = "jwt"
    api_key_id: str | None = None


class JWKSVerifier:
    """Verifies BetterAuth-issued JWTs against the Next.js JWKS endpoint."""

    def __init__(self, settings: Settings) -> None:
        base = settings.better_auth_url.rstrip("/")
        self.jwks_url = settings.better_auth_jwks_url or f"{base}/api/auth/jwks"
        self.issuer = settings.better_auth_issuer or base
        self.audience = settings.better_auth_audience
        self._jwk_client = PyJWKClient(self.jwks_url, cache_keys=True)

    def get_signing_key(self, token: str) -> Any:
        """Resolve the signing key for ``token`` from the JWKS client."""
        return self._jwk_client.get_signing_key_from_jwt(token).key

    def verify(self, token: str) -> AuthenticatedUser:
        """Validate ``token`` signature and claims, returning an ``AuthenticatedUser``."""
        try:
            signing_key = self.get_signing_key(token)
            payload = jwt.decode(
                token,
                signing_key,
                algorithms=_ALLOWED_ALGORITHMS,
                issuer=self.issuer,
                audience=self.audience,
                options={"require": ["exp", "sub"]},
            )
        except jwt.ExpiredSignatureError as exc:
            logger.info("Rejected expired BetterAuth JWT: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session token has expired.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc
        except jwt.PyJWTError as exc:
            logger.warning("Rejected invalid BetterAuth JWT: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication credentials.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc
        except Exception as exc:
            logger.error("Failed to verify BetterAuth JWT via JWKS (%s): %s", self.jwks_url, exc)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unable to verify authentication credentials.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

        user_id = str(payload.get("id") or payload.get("sub") or "")
        email = str(payload.get("email") or "")
        name = str(payload.get("name") or "")
        role = str(payload.get("role") or "")
        if not user_id or not role:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token missing required user claims.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return AuthenticatedUser(id=user_id, email=email, name=name, role=role)


def _extract_bearer_token(request: Request) -> str:
    auth_header = request.headers.get("Authorization")
    if not auth_header:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization header.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    scheme, _, token = auth_header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header format.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return token.strip()


class ApiKeyVerifier:
    """Verifies tenant-scoped API keys against the Next.js internal endpoint."""

    def __init__(self, settings: Settings) -> None:
        base = settings.better_auth_url.rstrip("/")
        self.verify_url = f"{base}/api/internal/api-keys/verify"
        self.internal_secret = settings.resolved_internal_api_secret
        self.cache_ttl_seconds = settings.api_key_cache_ttl_seconds
        self._cache: dict[str, tuple[float, AuthenticatedUser]] = {}

    async def verify(self, token: str) -> AuthenticatedUser:
        """Validate ``token`` via Next.js internal verification with short-lived TTL cache."""
        cache_key = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = time.monotonic()
        if self.cache_ttl_seconds > 0:
            cached = self._cache.get(cache_key)
            if cached is not None:
                expires_at, principal = cached
                if now < expires_at:
                    return principal
                self._cache.pop(cache_key, None)

        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.post(
                    self.verify_url,
                    headers={"X-Internal-Secret": self.internal_secret},
                    json={"token": token},
                )
        except httpx.HTTPError as exc:
            logger.error("Failed to verify API key via %s: %s", self.verify_url, exc)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unable to verify API key credentials.",
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc

        if response.status_code != status.HTTP_200_OK:
            logger.info("Rejected API key verification (status=%s)", response.status_code)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid, expired, or revoked API key.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        data = response.json()
        tenant_id = str(data.get("tenantId") or "")
        key_id = str(data.get("keyId") or "")
        created_by = str(data.get("createdByUserId") or "")
        if not tenant_id or not key_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid API key verification response.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        principal = AuthenticatedUser(
            id=created_by or f"apikey:{key_id}",
            email="",
            name=f"api-key:{key_id}",
            role="developer",
            tenant_id=tenant_id,
            auth_method="api_key",
            api_key_id=key_id,
        )
        if self.cache_ttl_seconds > 0:
            self._cache[cache_key] = (now + self.cache_ttl_seconds, principal)
        return principal


async def get_current_user(request: Request) -> AuthenticatedUser:
    """FastAPI dependency returning the authenticated user from Bearer JWT or API key."""
    token = _extract_bearer_token(request)
    if token.startswith(_API_KEY_PREFIX):
        api_verifier: ApiKeyVerifier = request.app.state.api_key_verifier
        return await api_verifier.verify(token)
    verifier: JWKSVerifier = request.app.state.jwks_verifier
    return verifier.verify(token)


async def get_optional_current_user(request: Request) -> AuthenticatedUser | None:
    """Enforce authentication when ``require_api_auth`` is enabled, else verify only if provided."""
    settings: Settings | None = getattr(request.app.state, "settings", None)
    require_auth = True if settings is None else settings.require_api_auth
    if require_auth:
        return await get_current_user(request)
    if not request.headers.get("Authorization"):
        return None
    return await get_current_user(request)


def require_permission(
    permission: Permission,
) -> Callable[[AuthenticatedUser], Coroutine[Any, Any, AuthenticatedUser]]:
    """Return a FastAPI dependency enforcing ``permission`` on the current user."""

    async def _dependency(
        user: AuthenticatedUser = Depends(get_current_user),  # noqa: B008
    ) -> AuthenticatedUser:
        if not has_permission(user.role, permission):
            logger.warning(
                "Permission denied: user=%s role=%s required=%s",
                user.id,
                user.role,
                permission.value,
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {permission.value}",
            )
        return user

    return _dependency


@dataclass(frozen=True)
class AnalyticsPrincipal:
    """Resolved caller identity and tenant scope for analytics queries."""

    user_id: str
    role: str
    allowed_tenant_ids: list[str] | None  # None = unrestricted (admin/superadmin)


async def get_analytics_principal(request: Request) -> AnalyticsPrincipal:
    """Authenticate analytics callers via internal BFF secret or Bearer token."""
    internal_secret = request.headers.get("X-Internal-Secret")
    if internal_secret is not None:
        expected = request.app.state.settings.resolved_internal_api_secret
        if not hmac.compare_digest(internal_secret, expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid internal authentication secret.",
            )
        user_id = (request.headers.get("X-Analytics-User-Id") or "").strip()
        role = (request.headers.get("X-Analytics-User-Role") or "developer").strip()
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing analytics user identity.",
            )
        if role in ("admin", "superadmin"):
            return AnalyticsPrincipal(user_id=user_id, role=role, allowed_tenant_ids=None)
        raw_tenants = request.headers.get("X-Analytics-Allowed-Tenants") or ""
        allowed = [t.strip() for t in raw_tenants.split(",") if t.strip()]
        return AnalyticsPrincipal(user_id=user_id, role=role, allowed_tenant_ids=allowed)

    user = await get_current_user(request)
    if user.role in ("admin", "superadmin"):
        return AnalyticsPrincipal(user_id=user.id, role=user.role, allowed_tenant_ids=None)
    allowed = [user.tenant_id] if user.tenant_id else []
    return AnalyticsPrincipal(user_id=user.id, role=user.role, allowed_tenant_ids=allowed)


async def require_platform_admin(request: Request) -> AuthenticatedUser:
    """Authenticate a platform admin via internal BFF secret or Bearer JWT."""
    internal_secret = request.headers.get("X-Internal-Secret")
    if internal_secret is not None:
        expected = request.app.state.settings.resolved_internal_api_secret
        if not hmac.compare_digest(internal_secret, expected):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid internal authentication secret.",
            )
        user_id = (request.headers.get("X-Platform-User-Id") or "").strip()
        role = (request.headers.get("X-Platform-User-Role") or "").strip()
        if not user_id or not role:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing platform user identity.",
            )
        if not has_permission(role, Permission.MODELS_MANAGE):
            logger.warning("Platform admin denied: user=%s role=%s", user_id, role)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {Permission.MODELS_MANAGE.value}",
            )
        return AuthenticatedUser(
            id=user_id,
            email="",
            name=user_id,
            role=role,
            auth_method="internal_bff",
        )

    user = await get_current_user(request)
    if not has_permission(user.role, Permission.MODELS_MANAGE):
        logger.warning(
            "Permission denied: user=%s role=%s required=%s",
            user.id,
            user.role,
            Permission.MODELS_MANAGE.value,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Missing required permission: {Permission.MODELS_MANAGE.value}",
        )
    return user
