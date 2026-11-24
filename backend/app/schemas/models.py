"""OpenAI-compatible ``/v1/models`` schemas."""

from __future__ import annotations

import re
from pathlib import PurePosixPath
from typing import Literal

from pydantic import BaseModel, SecretStr, field_validator

_REPO_ID_PATTERN = re.compile(r"^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$")


class ModelCapabilitiesSchema(BaseModel):
    """Capabilities supported by a local model."""

    text: bool = True
    vision: bool = False
    audio: bool = False
    video: bool = False
    reasoning: bool = True
    tools: bool = True
    embeddings: bool = False


class ModelObject(BaseModel):
    """OpenAI ``model`` object."""

    id: str
    object: Literal["model"] = "model"
    created: int
    owned_by: str = "local"
    kind: Literal["chat", "embedding"] = "chat"
    loaded: bool = False
    capabilities: ModelCapabilitiesSchema | None = None


class ModelListResponse(BaseModel):
    """OpenAI ``list`` response for ``GET /v1/models``."""

    object: Literal["list"] = "list"
    data: list[ModelObject]


class DownloadRequest(BaseModel):
    """Request payload for ``POST /v1/models/download``."""

    repo_id: str
    filename: str | None = None
    revision: str | None = None
    token: SecretStr | None = None

    @field_validator("repo_id")
    @classmethod
    def _validate_repo_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not _REPO_ID_PATTERN.match(cleaned) or ".." in cleaned.split("/"):
            raise ValueError("repo_id must be a valid 'owner/name' HuggingFace repository ID")
        return cleaned

    @field_validator("filename")
    @classmethod
    def _validate_filename(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("filename must not be empty when provided")
        if "\\" in cleaned or cleaned.startswith("/") or (len(cleaned) >= 2 and cleaned[1] == ":"):
            raise ValueError("filename must be a relative POSIX path inside the repository")
        parts = PurePosixPath(cleaned).parts
        if any(part in ("", ".", "..") for part in parts):
            raise ValueError("filename must not contain path traversal segments")
        return cleaned

    @field_validator("revision")
    @classmethod
    def _validate_revision(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned or ".." in cleaned or any(ch.isspace() for ch in cleaned):
            raise ValueError("revision must be a non-empty branch, tag, or commit hash")
        return cleaned


class DownloadProgressEvent(BaseModel):
    """Server-Sent Event payload streamed during model download."""

    event: Literal["started", "progress", "completed", "error"]
    status: str
    repo_id: str
    filename: str | None = None
    downloaded_bytes: int = 0
    total_bytes: int | None = None
    percent: float | None = None
    local_path: str | None = None
    message: str | None = None
    error: str | None = None


class DownloadedModelInfo(BaseModel):
    """Disk-backed metadata for a downloaded model in ``litert_models_dir``."""

    id: str
    relative_path: str
    size_bytes: int
    created: int
    is_directory: bool = False
    loaded: bool = False


class DownloadedModelListResponse(BaseModel):
    """Response payload for ``GET /v1/models/downloaded``."""

    object: Literal["list"] = "list"
    models_dir: str
    data: list[DownloadedModelInfo]


class DeleteModelResponse(BaseModel):
    """Response payload for ``DELETE /v1/models/{model_id}``."""

    id: str
    deleted: bool = True
    object: Literal["model.deleted"] = "model.deleted"


class CuratedModelInfo(BaseModel):
    """Curated Gemma 4 LiteRT-LM catalog entry enriched with local download state."""

    id: str
    name: str
    repo_id: str
    filename: str
    parameter_size: str
    description: str
    kind: Literal["chat", "embedding"] = "chat"
    downloaded: bool = False
    downloading: bool = False
    loaded: bool = False
    size_bytes: int | None = None
    created: int | None = None


class CuratedCatalogResponse(BaseModel):
    """Response payload for ``GET /api/platform/models/catalog``."""

    object: Literal["list"] = "list"
    models_dir: str
    data: list[CuratedModelInfo]


class RuntimeSettingsResponse(BaseModel):
    """Response payload for ``GET/PUT/DELETE /api/platform/settings``."""

    hf_token_configured: bool
    hf_token_hint: str | None = None


class RuntimeSettingsUpdateRequest(BaseModel):
    """Request payload for ``PUT /api/platform/settings``."""

    hf_token: str | None = None
