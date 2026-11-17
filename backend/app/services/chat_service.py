"""Bridges OpenAI Chat Completions requests to LiteRT-LM conversations."""

from __future__ import annotations

import json
import logging
import time
import uuid
from typing import Any, Literal

import litert_lm

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError, map_engine_error
from backend.app.engine.registry import ModelCapabilities
from backend.app.schemas.chat import (
    AssistantMessage,
    ChatCompletionChoice,
    ChatCompletionResponse,
    ChatMessage,
    CompletionTokensDetails,
    FunctionCallPayload,
    ToolCallResponse,
    Usage,
)
from backend.app.services.media import build_multimodal_contents
from backend.app.services.structured import validate_json_output

logger = logging.getLogger("berkelium.services.chat")

_REASONING_BUDGET_MAP: dict[str, int] = {
    "none": 0,
    "low": 256,
    "medium": 1024,
    "high": -1,
}


def extract_text_from_message(msg: ChatMessage) -> str:
    """Extract plain text from a string or multimodal content array."""
    if msg.content is None:
        return ""
    if isinstance(msg.content, str):
        return msg.content
    parts: list[str] = []
    for item in msg.content:
        if item.get("type") == "text" and isinstance(item.get("text"), str):
            parts.append(item["text"])
    return "\n".join(parts)


def extract_litert_text(msg: Any) -> str:
    """Extract text from a ``litert_lm.Message`` across SDK versions."""
    contents = getattr(msg, "contents", None)
    if contents is not None:
        texts: list[str] = []
        for item in contents:
            txt = getattr(item, "text", None)
            if isinstance(txt, str):
                texts.append(txt)
        if texts:
            return "".join(texts)
    if isinstance(msg, dict):
        parts = []
        for item in msg.get("content", []):
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text", "")))
        return "".join(parts)
    return ""


def extract_litert_thought(msg: Any) -> str | None:
    """Extract reasoning/thought channel text from a ``litert_lm.Message``."""
    channels = getattr(msg, "channels", None)
    if isinstance(channels, dict):
        thought = channels.get("thought")
        if isinstance(thought, str) and thought:
            return thought
    if isinstance(msg, dict):
        ch = msg.get("channels")
        if isinstance(ch, dict):
            thought = ch.get("thought")
            if isinstance(thought, str) and thought:
                return thought
    return None


def build_thinking_config(reasoning_effort: str | None) -> litert_lm.ThinkingConfig | None:
    """Map OpenAI ``reasoning_effort`` to ``litert_lm.ThinkingConfig``."""
    if reasoning_effort is None:
        return None
    budget = _REASONING_BUDGET_MAP.get(reasoning_effort, -1)
    return litert_lm.ThinkingConfig(
        enable_thinking=(budget != 0),
        thinking_token_budget=budget,
    )


def build_sampler_config(
    temperature: float | None,
    top_p: float | None,
    top_k: int | None,
    seed: int | None,
) -> litert_lm.SamplerConfig | None:
    """Build ``litert_lm.SamplerConfig`` when any sampling parameter is specified."""
    if all(v is None for v in (temperature, top_p, top_k, seed)):
        return None
    return litert_lm.SamplerConfig(
        temperature=temperature,
        top_p=top_p,
        top_k=top_k,
        seed=seed,
    )


async def build_litert_history(
    messages: list[ChatMessage],
    capabilities: ModelCapabilities,
    settings: Settings,
    *,
    system_hint: str | None = None,
) -> tuple[list[litert_lm.Message], litert_lm.Message]:
    """Split OpenAI ``messages`` into seed history and the final turn to send."""
    if not messages:
        raise OpenAIError("messages must not be empty.", status_code=400, param="messages")

    converted: list[litert_lm.Message] = []
    if system_hint:
        converted.append(
            litert_lm.Message(
                role=litert_lm.Role.SYSTEM,
                contents=litert_lm.Contents.of(system_hint),
            )
        )

    for idx, msg in enumerate(messages):
        if msg.role in ("system", "developer"):
            text = extract_text_from_message(msg)
            converted.append(
                litert_lm.Message(
                    role=litert_lm.Role.SYSTEM,
                    contents=litert_lm.Contents.of(text),
                )
            )
        elif msg.role == "user":
            contents = await build_multimodal_contents(
                msg.content,
                capabilities,
                settings,
                param_prefix=f"messages[{idx}]",
            )
            converted.append(
                litert_lm.Message(
                    role=litert_lm.Role.USER,
                    contents=contents,
                )
            )
        elif msg.role == "assistant":
            text = extract_text_from_message(msg)
            tc_list: list[litert_lm.ToolCall] = []
            for tc in msg.tool_calls or []:
                fn = tc.get("function", {})
                raw_args = fn.get("arguments", "{}")
                try:
                    parsed_args = (
                        json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                    )
                except Exception:
                    parsed_args = {"raw": raw_args}
                tc_list.append(
                    litert_lm.ToolCall(
                        name=str(fn.get("name", "")),
                        arguments=parsed_args,
                        id=tc.get("id"),
                    )
                )
            contents = litert_lm.Contents.of(text) if text else litert_lm.Contents.empty()
            converted.append(
                litert_lm.Message(
                    role=litert_lm.Role.MODEL,
                    contents=contents,
                    tool_calls=tc_list,
                )
            )
        elif msg.role == "tool":
            text = extract_text_from_message(msg)
            try:
                payload: Any = json.loads(text)
            except Exception:
                payload = text
            tool_name = msg.name or msg.tool_call_id or "tool"
            converted.append(
                litert_lm.Message(
                    role=litert_lm.Role.TOOL,
                    contents=litert_lm.Contents.of(
                        litert_lm.Content.ToolResponse(name=tool_name, response=payload)
                    ),
                )
            )

    return converted[:-1], converted[-1]


def compute_usage(
    conversation: Any, prompt_text: str, completion_text: str, thought_text: str | None
) -> Usage:
    """Compute token usage from ``BenchmarkInfo`` or a deterministic character heuristic."""
    try:
        info = conversation.get_benchmark_info()
        prompt_tokens = int(getattr(info, "last_prefill_token_count", 0) or 0)
        completion_tokens = int(getattr(info, "last_decode_token_count", 0) or 0)
        if prompt_tokens > 0 or completion_tokens > 0:
            reasoning_tokens = max(0, len(thought_text) // 4) if thought_text else 0
            return Usage(
                prompt_tokens=prompt_tokens,
                completion_tokens=completion_tokens,
                total_tokens=prompt_tokens + completion_tokens,
                completion_tokens_details=CompletionTokensDetails(
                    reasoning_tokens=reasoning_tokens
                ),
            )
    except Exception:
        pass

    p_est = max(1, len(prompt_text) // 4)
    r_est = max(0, len(thought_text) // 4) if thought_text else 0
    c_est = max(1, len(completion_text) // 4) + r_est
    return Usage(
        prompt_tokens=p_est,
        completion_tokens=c_est,
        total_tokens=p_est + c_est,
        completion_tokens_details=CompletionTokensDetails(reasoning_tokens=r_est),
    )


def apply_stop_sequences(text: str, stop: str | list[str] | None) -> tuple[str, bool]:
    """Truncate text at the earliest stop sequence if present."""
    if not stop or not text:
        return text, False
    stops = [stop] if isinstance(stop, str) else [s for s in stop if s]
    earliest: int | None = None
    for s in stops:
        idx = text.find(s)
        if idx != -1 and (earliest is None or idx < earliest):
            earliest = idx
    if earliest is not None:
        return text[:earliest], True
    return text, False


def build_tool_calls_response(raw_tool_calls: list[Any]) -> list[ToolCallResponse]:
    """Convert LiteRT-LM ``ToolCall`` objects into OpenAI ``ToolCallResponse`` objects."""
    result: list[ToolCallResponse] = []
    for tc in raw_tool_calls:
        tc_id = getattr(tc, "id", None) or f"call_{uuid.uuid4().hex[:12]}"
        name = getattr(tc, "name", "")
        args = getattr(tc, "arguments", {})
        args_str = args if isinstance(args, str) else json.dumps(args, ensure_ascii=False)
        result.append(
            ToolCallResponse(
                id=str(tc_id),
                function=FunctionCallPayload(name=str(name), arguments=args_str),
            )
        )
    return result


def run_non_streaming_sync(
    engine: Any,
    *,
    model_id: str,
    system_fingerprint: str,
    history: list[litert_lm.Message],
    last_message: litert_lm.Message,
    sampler_config: litert_lm.SamplerConfig | None,
    thinking_config: litert_lm.ThinkingConfig | None,
    max_output_tokens: int | None,
    stop: str | list[str] | None,
    tools: list[Any] | None = None,
    constrained_config: litert_lm.ConstrainedDecodingConfig | None = None,
    response_format: litert_lm.ResponseFormat | None = None,
    json_schema: dict[str, Any] | None = None,
    require_json: bool = False,
) -> ChatCompletionResponse:
    """Execute a synchronous non-streaming inference turn inside a worker thread."""
    conv_kwargs: dict[str, Any] = {}
    if history:
        conv_kwargs["messages"] = history
    if sampler_config is not None:
        conv_kwargs["sampler_config"] = sampler_config
    if thinking_config is not None:
        conv_kwargs["thinking_config"] = thinking_config
    if max_output_tokens is not None:
        conv_kwargs["max_output_tokens"] = max_output_tokens
    if tools:
        conv_kwargs["tools"] = tools
        conv_kwargs["automatic_tool_calling"] = False
    if constrained_config is not None:
        conv_kwargs["constrained_decoding_config"] = constrained_config

    send_kwargs: dict[str, Any] = {}
    if thinking_config is not None:
        send_kwargs["thinking_config"] = thinking_config
    if max_output_tokens is not None:
        send_kwargs["max_output_tokens"] = max_output_tokens
    if response_format is not None:
        send_kwargs["response_format"] = response_format

    try:
        with engine.create_conversation(**conv_kwargs) as conversation:
            reply = conversation.send_message(last_message, **send_kwargs)
            raw_text = extract_litert_text(reply)
            thought = extract_litert_thought(reply)
            raw_tool_calls = list(getattr(reply, "tool_calls", None) or [])

            text, hit_stop = apply_stop_sequences(raw_text, stop)
            tool_calls = build_tool_calls_response(raw_tool_calls) if raw_tool_calls else None

            finish_reason: Literal["stop", "length", "tool_calls", "content_filter"] = "stop"
            if tool_calls:
                finish_reason = "tool_calls"
            elif max_output_tokens is not None and not hit_stop:
                usage_check = compute_usage(conversation, "", text, thought)
                if usage_check.completion_tokens >= max_output_tokens:
                    finish_reason = "length"

            if require_json and not tool_calls and finish_reason != "length":
                validation_err = validate_json_output(text, json_schema)
                attempts = 0
                while validation_err is not None and attempts < 2:
                    attempts += 1
                    logger.warning(
                        "Structured output repair attempt %d: %s", attempts, validation_err
                    )
                    repair_prompt = (
                        f"Your previous response was invalid ({validation_err}). "
                        "Return ONLY valid JSON matching the required schema."
                    )
                    reply = conversation.send_message(repair_prompt, **send_kwargs)
                    text, _ = apply_stop_sequences(extract_litert_text(reply), stop)
                    thought = extract_litert_thought(reply) or thought
                    validation_err = validate_json_output(text, json_schema)
                if validation_err is not None:
                    raise OpenAIError(
                        f"Model failed to produce valid structured JSON: {validation_err}",
                        status_code=500,
                        error_type="server_error",
                        code="invalid_json_output",
                    )

            usage = compute_usage(conversation, extract_litert_text(last_message), text, thought)
            return ChatCompletionResponse(
                id=f"chatcmpl-{uuid.uuid4().hex[:24]}",
                created=int(time.time()),
                model=model_id,
                system_fingerprint=system_fingerprint,
                choices=[
                    ChatCompletionChoice(
                        index=0,
                        message=AssistantMessage(
                            content=None if tool_calls and not text else text,
                            reasoning_content=thought,
                            tool_calls=tool_calls,
                        ),
                        finish_reason=finish_reason,
                    )
                ],
                usage=usage,
            )
    except OpenAIError:
        raise
    except Exception as exc:
        raise map_engine_error(exc) from exc
