"""Embedding computation, dimension truncation, L2 normalization, and encoding."""

from __future__ import annotations

import base64
import logging
import math
import struct
from typing import Any, Literal

from backend.app.core.errors import OpenAIError, map_engine_error
from backend.app.schemas.embeddings import EmbeddingObject

logger = logging.getLogger("berkelium.services.embedding")


def _estimate_tokens(text: str) -> int:
    """Estimate token count when the engine does not expose a tokenizer."""
    words = len(text.split())
    chars = max(1, (len(text) + 3) // 4)
    return max(1, words, chars)


def _l2_normalize(vector: list[float]) -> list[float]:
    norm = math.sqrt(sum(x * x for x in vector))
    if norm <= 0.0:
        return vector
    return [x / norm for x in vector]


def _encode_base64_float32(vector: list[float]) -> str:
    packed = struct.pack(f"<{len(vector)}f", *vector)
    return base64.b64encode(packed).decode("ascii")


def _build_embedding_options(dimensions: int | None) -> Any:
    try:
        import litert_lm

        options_cls = getattr(litert_lm, "EmbeddingOptions", None)
        if options_cls is not None:
            return options_cls(normalize=True, output_size=dimensions)
    except Exception:  # pragma: no cover - defensive fallback
        pass
    return None


def compute_embeddings(
    engine: Any,
    texts: list[str],
    *,
    encoding_format: Literal["float", "base64"] = "float",
    dimensions: int | None = None,
    max_context_tokens: int | None = None,
) -> tuple[list[EmbeddingObject], int]:
    """Compute embeddings synchronously for ``texts`` using ``engine``."""
    effective_max = getattr(engine, "max_input_length", None) or max_context_tokens
    total_tokens = 0
    estimated_flags = False

    for text in texts:
        tokens = _estimate_tokens(text)
        estimated_flags = True
        if effective_max is not None and tokens > effective_max:
            raise OpenAIError(
                f"Input text (~{tokens} tokens) exceeds model max context length ({effective_max}).",
                status_code=400,
                error_type="invalid_request_error",
                param="input",
                code="context_length_exceeded",
            )
        total_tokens += tokens

    if estimated_flags:
        logger.debug("Using estimated token count (%d) for embedding usage", total_tokens)

    options = _build_embedding_options(dimensions)
    results: list[EmbeddingObject] = []

    for idx, text in enumerate(texts):
        try:
            raw_resp = (
                engine.compute_embedding(text, options=options)
                if options is not None
                else engine.compute_embedding(text)
            )
        except Exception as exc:
            raise map_engine_error(exc) from exc

        vector = [float(v) for v in raw_resp.embedding]
        if dimensions is not None:
            if dimensions > len(vector):
                raise OpenAIError(
                    f"Requested dimensions ({dimensions}) exceeds model native dimension ({len(vector)}).",
                    status_code=400,
                    error_type="invalid_request_error",
                    param="dimensions",
                    code="invalid_dimensions",
                )
            if len(vector) > dimensions:
                vector = vector[:dimensions]
            vector = _l2_normalize(vector)

        encoded: list[float] | str = (
            _encode_base64_float32(vector) if encoding_format == "base64" else vector
        )
        results.append(EmbeddingObject(index=idx, embedding=encoded))

    return results, total_tokens
