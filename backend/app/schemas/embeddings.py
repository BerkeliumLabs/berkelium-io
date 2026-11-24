"""OpenAI-compatible ``/v1/embeddings`` Pydantic schemas."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_EMBEDDING_BATCH_SIZE = 2048


class EmbeddingRequest(BaseModel):
    """Request payload for ``POST /v1/embeddings``."""

    model_config = ConfigDict(extra="allow")

    model: str = Field(..., min_length=1)
    input: str | list[str]
    encoding_format: Literal["float", "base64"] = "float"
    dimensions: int | None = Field(default=None, gt=0)
    user: str | None = None

    @field_validator("input", mode="before")
    @classmethod
    def _validate_input(cls, value: object) -> str | list[str]:
        if isinstance(value, str):
            if not value:
                raise ValueError("input string must not be empty")
            return value
        if isinstance(value, list):
            if not value:
                raise ValueError("input list must not be empty")
            if len(value) > MAX_EMBEDDING_BATCH_SIZE:
                raise ValueError(
                    f"input batch size {len(value)} exceeds maximum of {MAX_EMBEDDING_BATCH_SIZE}"
                )
            if any(isinstance(item, int) and not isinstance(item, bool) for item in value):
                raise ValueError(
                    "Token-array inputs are not supported; provide a string or list of strings"
                )
            if any(
                isinstance(item, list)
                and any(isinstance(sub, int) and not isinstance(sub, bool) for sub in item)
                for item in value
            ):
                raise ValueError(
                    "Token-array inputs are not supported; provide a string or list of strings"
                )
            if not all(isinstance(item, str) for item in value):
                raise ValueError("input list must contain only strings")
            if any(not item for item in value):
                raise ValueError("input list must not contain empty strings")
            return value
        raise ValueError("input must be a non-empty string or list of non-empty strings")

    def normalized_inputs(self) -> list[str]:
        """Return input as a non-empty list of strings."""
        return [self.input] if isinstance(self.input, str) else list(self.input)


class EmbeddingObject(BaseModel):
    """Single embedding vector item in ``CreateEmbeddingResponse``."""

    object: Literal["embedding"] = "embedding"
    index: int
    embedding: list[float] | str


class EmbeddingUsage(BaseModel):
    """Token usage summary for an embeddings request."""

    prompt_tokens: int
    total_tokens: int


class EmbeddingResponse(BaseModel):
    """OpenAI-compatible ``list`` response for ``POST /v1/embeddings``."""

    object: Literal["list"] = "list"
    data: list[EmbeddingObject]
    model: str
    usage: EmbeddingUsage
