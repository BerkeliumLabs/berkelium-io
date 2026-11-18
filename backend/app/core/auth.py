"""BetterAuth JWT / JWKS verification and FastAPI permission dependencies."""

from __future__ import annotations

import logging
from collections.abc import Callable, Coroutine
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from jwt import PyJWKClient

from backend.app.config import Settings
from backend.app.core.permissions import Permission, has_permission

logger = logging.getLogger("berkelium.auth")

_ALLOWED_ALGORITHMS = ["EdDSA", "RS256", "ES256"]


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified BetterAuth user extracted from a JWT."""

    id: str
    email: str
    name: str
    role: str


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


async def get_current_user(request: Request) -> AuthenticatedUser:
    """FastAPI dependency returning the authenticated user from Bearer JWT."""
    token = _extract_bearer_token(request)
    verifier: JWKSVerifier = request.app.state.jwks_verifier
    return verifier.verify(token)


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
