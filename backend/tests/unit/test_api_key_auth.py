"""Unit tests for dual BetterAuth JWT and tenant API key authentication."""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.core.auth import ApiKeyVerifier


@pytest.mark.asyncio
async def test_api_key_verifier_accepts_valid_key_and_caches() -> None:
    settings = Settings(
        better_auth_url="http://localhost:3000",
        internal_api_secret="test-internal-secret",
        api_key_cache_ttl_seconds=30.0,
    )
    verifier = ApiKeyVerifier(settings)

    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.json.return_value = {
        "valid": True,
        "keyId": "key-1",
        "tenantId": "tenant-1",
        "tenantSlug": "acme",
        "createdByUserId": "user-1",
    }

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_response

    with patch("backend.app.core.auth.httpx.AsyncClient", return_value=mock_client):
        first = await verifier.verify("bk_live_validtoken123")
        second = await verifier.verify("bk_live_validtoken123")

    assert first.tenant_id == "tenant-1"
    assert first.auth_method == "api_key"
    assert second == first
    assert mock_client.post.await_count == 1


@pytest.mark.asyncio
async def test_api_key_verifier_rejects_revoked_or_invalid_key() -> None:
    settings = Settings(
        better_auth_url="http://localhost:3000",
        internal_api_secret="test-internal-secret",
        api_key_cache_ttl_seconds=30.0,
    )
    verifier = ApiKeyVerifier(settings)

    mock_response = MagicMock()
    mock_response.status_code = 401
    mock_response.json.return_value = {"error": "Invalid, expired, or revoked API key."}

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_response

    with (
        patch("backend.app.core.auth.httpx.AsyncClient", return_value=mock_client),
        pytest.raises(Exception) as exc_info,
    ):
        await verifier.verify("bk_live_revokedtoken")

    assert getattr(exc_info.value, "status_code", None) == 401


@pytest.mark.asyncio
async def test_api_key_verifier_handles_network_error_with_401() -> None:
    settings = Settings(
        better_auth_url="http://localhost:3000",
        internal_api_secret="test-internal-secret",
    )
    verifier = ApiKeyVerifier(settings)

    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.side_effect = httpx.ConnectError("connection refused")

    with (
        patch("backend.app.core.auth.httpx.AsyncClient", return_value=mock_client),
        pytest.raises(Exception) as exc_info,
    ):
        await verifier.verify("bk_live_unreachable")

    assert getattr(exc_info.value, "status_code", None) == 401


def test_v1_models_accepts_valid_api_key_and_rejects_bad_key(client: TestClient) -> None:
    async def fake_verify(token: str) -> Any:
        from fastapi import HTTPException

        from backend.app.core.auth import AuthenticatedUser

        if token == "bk_live_good":
            return AuthenticatedUser(
                id="user-1",
                email="",
                name="api-key:key-1",
                role="developer",
                tenant_id="tenant-1",
                auth_method="api_key",
            )
        raise HTTPException(status_code=401, detail="Invalid API key")

    client.app.state.api_key_verifier.verify = fake_verify  # type: ignore[attr-defined]

    ok_resp = client.get("/v1/models", headers={"Authorization": "Bearer bk_live_good"})
    assert ok_resp.status_code == 200

    bad_resp = client.get("/v1/models", headers={"Authorization": "Bearer bk_live_bad"})
    assert bad_resp.status_code == 401

    malformed_resp = client.get("/v1/models", headers={"Authorization": "Basic abc"})
    assert malformed_resp.status_code == 401
