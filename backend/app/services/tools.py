"""OpenAI tool/function calling adapter for LiteRT-LM."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

import litert_lm

from backend.app.core.errors import OpenAIError


class OpenAIToolAdapter(litert_lm.Tool):
    """Wraps an OpenAI function tool schema as a ``litert_lm.Tool``."""

    def __init__(self, name: str, description: str, parameters: dict[str, Any]) -> None:
        self._name = name
        self._description = description
        self._parameters = parameters

    def get_tool_description(self) -> dict[str, Any]:
        """Return OpenAPI-compatible schema consumed by LiteRT-LM."""
        desc: dict[str, Any] = {"name": self._name}
        if self._description:
            desc["description"] = self._description
        if self._parameters:
            desc["parameters"] = self._parameters
        return desc

    def execute(self, param: Mapping[str, Any]) -> Any:
        """Not invoked because ``automatic_tool_calling=False``."""
        raise RuntimeError(f"Tool '{self._name}' must be executed by the OpenAI client.")


def prepare_tools(
    tools: list[dict[str, Any]] | None,
    tool_choice: str | dict[str, Any] | None,
) -> tuple[list[OpenAIToolAdapter] | None, str | None]:
    """Validate OpenAI ``tools`` / ``tool_choice`` and return adapters + optional hint.

    Returns ``(adapters, system_hint)``. When ``tool_choice == "none"``, adapters is ``None``.
    """
    if tool_choice == "none":
        return None, None

    if not tools:
        if isinstance(tool_choice, dict) or tool_choice == "required":
            raise OpenAIError(
                "tool_choice requires at least one tool in 'tools'.",
                status_code=400,
                param="tool_choice",
                code="invalid_tool_choice",
            )
        return None, None

    adapters: list[OpenAIToolAdapter] = []
    seen_names: set[str] = set()
    for idx, item in enumerate(tools):
        if not isinstance(item, dict) or item.get("type") != "function":
            raise OpenAIError(
                f"tools[{idx}].type must be 'function'.",
                status_code=400,
                param=f"tools[{idx}].type",
                code="invalid_tool_definition",
            )
        fn = item.get("function")
        if (
            not isinstance(fn, dict)
            or not isinstance(fn.get("name"), str)
            or not fn["name"].strip()
        ):
            raise OpenAIError(
                f"tools[{idx}].function.name must be a non-empty string.",
                status_code=400,
                param=f"tools[{idx}].function.name",
                code="invalid_tool_definition",
            )
        name = fn["name"].strip()
        description = str(fn.get("description") or "")
        parameters = fn.get("parameters") or {"type": "object", "properties": {}}
        if not isinstance(parameters, dict):
            raise OpenAIError(
                f"tools[{idx}].function.parameters must be a JSON Schema object.",
                status_code=400,
                param=f"tools[{idx}].function.parameters",
                code="invalid_tool_definition",
            )
        seen_names.add(name)
        adapters.append(
            OpenAIToolAdapter(name=name, description=description, parameters=parameters)
        )

    hint: str | None = None
    if isinstance(tool_choice, dict):
        fn_choice = tool_choice.get("function") if tool_choice.get("type") == "function" else None
        target_name = fn_choice.get("name") if isinstance(fn_choice, dict) else None
        if not isinstance(target_name, str) or target_name not in seen_names:
            raise OpenAIError(
                f"tool_choice references unknown function '{target_name}'.",
                status_code=400,
                param="tool_choice",
                code="invalid_tool_choice",
            )
        adapters = [a for a in adapters if a.get_tool_description()["name"] == target_name]
        hint = f"You MUST call the function '{target_name}' to answer this request."
    elif tool_choice == "required":
        hint = "You MUST call at least one of the provided functions to answer this request."
    elif isinstance(tool_choice, str) and tool_choice != "auto":
        raise OpenAIError(
            f"Unsupported tool_choice '{tool_choice}'.",
            status_code=400,
            param="tool_choice",
            code="invalid_tool_choice",
        )

    return adapters, hint
