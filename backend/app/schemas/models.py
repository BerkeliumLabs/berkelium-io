"""OpenAI-compatible ``/v1/models`` schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel


class ModelCapabilitiesSchema(BaseModel):
    """Capabilities supported by a local model."""

    text: bool = True
    vision: bool = False
    audio: bool = False
    video: bool = False
    reasoning: bool = True
    tools: bool = True


class ModelObject(BaseModel):
    """OpenAI ``model`` object."""

    id: str
    object: Literal["model"] = "model"
    created: int
    owned_by: str = "local"
    loaded: bool = False
    capabilities: ModelCapabilitiesSchema | None = None


class ModelListResponse(BaseModel):
    """OpenAI ``list`` response for ``GET /v1/models``."""

    object: Literal["list"] = "list"
    data: list[ModelObject]
