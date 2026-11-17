"""OpenAI-compatible Chat Completions request, response, and streaming chunk schemas."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


class StreamOptions(BaseModel):
    """Options controlling SSE streaming output."""

    include_usage: bool = False


class ChatMessage(BaseModel):
    """Inbound OpenAI chat message."""

    role: Literal["system", "developer", "user", "assistant", "tool"]
    content: str | list[dict[str, Any]] | None = None
    name: str | None = None
    tool_calls: list[dict[str, Any]] | None = None
    tool_call_id: str | None = None


class ChatCompletionRequest(BaseModel):
    """OpenAI ``POST /v1/chat/completions`` request payload."""

    model_config = ConfigDict(extra="allow")

    model: str = Field(min_length=1)
    messages: list[ChatMessage] = Field(min_length=1)
    stream: bool = False
    stream_options: StreamOptions | None = None

    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    top_p: float | None = Field(default=None, gt=0.0, le=1.0)
    top_k: int | None = Field(default=None, ge=1)
    max_tokens: int | None = Field(default=None, ge=1)
    max_completion_tokens: int | None = Field(default=None, ge=1)
    seed: int | None = None
    stop: str | list[str] | None = None

    n: int = Field(default=1, ge=1)
    logprobs: bool | None = None
    reasoning_effort: Literal["none", "low", "medium", "high"] | None = None

    tools: list[dict[str, Any]] | None = None
    tool_choice: str | dict[str, Any] | None = None
    parallel_tool_calls: bool = True
    response_format: dict[str, Any] | None = None

    @model_validator(mode="after")
    def _validate_supported_params(self) -> ChatCompletionRequest:
        if self.n > 1:
            raise ValueError("n > 1 is not supported; only n=1 is supported.")
        if self.logprobs:
            raise ValueError("logprobs is not supported.")
        return self

    def effective_max_tokens(self) -> int | None:
        """Return ``max_completion_tokens`` if set, else ``max_tokens``."""
        return (
            self.max_completion_tokens
            if self.max_completion_tokens is not None
            else self.max_tokens
        )


class CompletionTokensDetails(BaseModel):
    """Breakdown of completion tokens including reasoning tokens."""

    reasoning_tokens: int = 0


class Usage(BaseModel):
    """Token usage statistics."""

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    completion_tokens_details: CompletionTokensDetails | None = None


class FunctionCallPayload(BaseModel):
    """Function name and JSON-encoded arguments string."""

    name: str
    arguments: str


class ToolCallResponse(BaseModel):
    """Outbound OpenAI tool call."""

    id: str
    type: Literal["function"] = "function"
    function: FunctionCallPayload


class AssistantMessage(BaseModel):
    """Outbound assistant message."""

    role: Literal["assistant"] = "assistant"
    content: str | None = None
    reasoning_content: str | None = None
    tool_calls: list[ToolCallResponse] | None = None


class ChatCompletionChoice(BaseModel):
    """Single choice in a non-streaming response."""

    index: int = 0
    message: AssistantMessage
    finish_reason: Literal["stop", "length", "tool_calls", "content_filter"]


class ChatCompletionResponse(BaseModel):
    """OpenAI ``chat.completion`` response object."""

    id: str
    object: Literal["chat.completion"] = "chat.completion"
    created: int
    model: str
    system_fingerprint: str
    choices: list[ChatCompletionChoice]
    usage: Usage


class ChunkDelta(BaseModel):
    """Delta payload inside a streaming chunk."""

    role: Literal["assistant"] | None = None
    content: str | None = None
    reasoning_content: str | None = None
    tool_calls: list[dict[str, Any]] | None = None


class ChunkChoice(BaseModel):
    """Single choice in a streaming chunk."""

    index: int = 0
    delta: ChunkDelta
    finish_reason: Literal["stop", "length", "tool_calls", "content_filter"] | None = None


class ChatCompletionChunk(BaseModel):
    """OpenAI ``chat.completion.chunk`` SSE event payload."""

    id: str
    object: Literal["chat.completion.chunk"] = "chat.completion.chunk"
    created: int
    model: str
    system_fingerprint: str
    choices: list[ChunkChoice]
    usage: Usage | None = None
