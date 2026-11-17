"""Structured outputs (``json_object`` and ``json_schema``) via LiteRT-LM + validation."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from typing import Any

import jsonschema
import litert_lm

from backend.app.core.errors import OpenAIError

logger = logging.getLogger("berkelium.services.structured")


@dataclass(frozen=True)
class StructuredPlan:
    """Resolved constrained-decoding configuration and validation schema."""

    constrained_config: litert_lm.ConstrainedDecodingConfig | None
    response_format: litert_lm.ResponseFormat | None
    json_schema: dict[str, Any] | None
    require_json: bool = False


def prepare_structured_output(raw: dict[str, Any] | None) -> StructuredPlan:
    """Validate OpenAI ``response_format`` and build LiteRT-LM constrained decoding objects."""
    if raw is None:
        return StructuredPlan(None, None, None, require_json=False)

    fmt_type = raw.get("type")
    if fmt_type == "text":
        return StructuredPlan(None, None, None, require_json=False)

    constrained = litert_lm.ConstrainedDecodingConfig(
        enable=True,
        provider=litert_lm.LiteRtLmConstraintProviderType.LL_GUIDANCE,
    )

    if fmt_type == "json_object":
        schema: dict[str, Any] = {"type": "object"}
        return StructuredPlan(
            constrained_config=constrained,
            response_format=litert_lm.ResponseFormat.json(schema),
            json_schema=schema,
            require_json=True,
        )

    if fmt_type == "json_schema":
        js = raw.get("json_schema")
        if not isinstance(js, dict):
            raise OpenAIError(
                "response_format.json_schema must be an object.",
                status_code=400,
                param="response_format",
                code="invalid_response_format",
            )
        schema_obj = js.get("schema")
        if not isinstance(schema_obj, dict):
            raise OpenAIError(
                "response_format.json_schema.schema must be a JSON Schema object.",
                status_code=400,
                param="response_format",
                code="invalid_response_format",
            )
        try:
            jsonschema.Draft202012Validator.check_schema(schema_obj)
        except jsonschema.SchemaError as exc:
            raise OpenAIError(
                f"Invalid JSON schema in response_format: {exc.message}",
                status_code=400,
                param="response_format",
                code="invalid_response_format",
            ) from exc
        return StructuredPlan(
            constrained_config=constrained,
            response_format=litert_lm.ResponseFormat.json(schema_obj),
            json_schema=schema_obj,
            require_json=True,
        )

    raise OpenAIError(
        f"Unsupported response_format.type '{fmt_type}'. Expected 'text', 'json_object', or 'json_schema'.",
        status_code=400,
        param="response_format",
        code="invalid_response_format",
    )


def validate_json_output(text: str, schema: dict[str, Any] | None) -> str | None:
    """Return ``None`` if ``text`` is valid JSON matching ``schema``, else an error reason."""
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        return f"Output is not valid JSON: {exc.msg}"

    if schema is not None:
        try:
            jsonschema.validate(instance=parsed, schema=schema)
        except jsonschema.ValidationError as exc:
            return f"Output failed JSON schema validation: {exc.message}"
    return None
