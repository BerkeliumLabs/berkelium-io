"""Unit tests for ``backend.app.services.embedding_service``."""

from __future__ import annotations

import base64
import math
import struct

import pytest

from backend.app.core.errors import OpenAIError
from backend.app.services.embedding_service import compute_embeddings
from backend.tests.conftest import FakeEmbeddingEngine


def test_compute_embeddings_single_float() -> None:
    engine = FakeEmbeddingEngine(native_dim=8)
    items, prompt_tokens = compute_embeddings(
        engine,
        ["hello world"],
        encoding_format="float",
        dimensions=None,
    )
    assert len(items) == 1
    assert items[0].index == 0
    assert isinstance(items[0].embedding, list)
    assert len(items[0].embedding) == 8
    assert prompt_tokens >= 1


def test_compute_embeddings_batch_preserves_order() -> None:
    engine = FakeEmbeddingEngine(native_dim=6)
    items, prompt_tokens = compute_embeddings(
        engine,
        ["alpha", "beta", "gamma"],
        encoding_format="float",
        dimensions=None,
    )
    assert [item.index for item in items] == [0, 1, 2]
    assert len(engine.calls) == 3
    assert prompt_tokens >= 3


def test_compute_embeddings_dimensions_truncates_and_renormalizes() -> None:
    engine = FakeEmbeddingEngine(native_dim=8)
    engine.custom_vectors = [[3.0, 4.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0]]
    items, _ = compute_embeddings(
        engine,
        ["truncate me"],
        encoding_format="float",
        dimensions=2,
    )
    vec = items[0].embedding
    assert isinstance(vec, list)
    assert len(vec) == 2
    assert math.isclose(vec[0], 0.6, rel_tol=1e-5)
    assert math.isclose(vec[1], 0.8, rel_tol=1e-5)
    norm = math.sqrt(sum(x * x for x in vec))
    assert math.isclose(norm, 1.0, rel_tol=1e-5)


def test_compute_embeddings_dimensions_exceeding_native_raises_400() -> None:
    engine = FakeEmbeddingEngine(native_dim=4)
    with pytest.raises(OpenAIError) as exc_info:
        compute_embeddings(
            engine,
            ["too many dims"],
            encoding_format="float",
            dimensions=16,
        )
    assert exc_info.value.status_code == 400
    assert exc_info.value.param == "dimensions"


def test_compute_embeddings_base64_little_endian_float32() -> None:
    engine = FakeEmbeddingEngine(native_dim=4)
    engine.custom_vectors = [[1.0, 0.0, -0.5, 0.25]]
    items, _ = compute_embeddings(
        engine,
        ["encode"],
        encoding_format="base64",
        dimensions=None,
    )
    encoded = items[0].embedding
    assert isinstance(encoded, str)
    raw = base64.b64decode(encoded)
    unpacked = list(struct.unpack("<4f", raw))
    assert len(unpacked) == 4
    assert math.isclose(unpacked[0], 1.0, rel_tol=1e-5)
    assert math.isclose(unpacked[2], -0.5, rel_tol=1e-5)
    assert math.isclose(unpacked[3], 0.25, rel_tol=1e-5)


def test_compute_embeddings_exceeding_max_context_raises_400() -> None:
    engine = FakeEmbeddingEngine(native_dim=4)
    with pytest.raises(OpenAIError) as exc_info:
        compute_embeddings(
            engine,
            ["word " * 50],
            encoding_format="float",
            dimensions=None,
            max_context_tokens=10,
        )
    assert exc_info.value.status_code == 400
    assert exc_info.value.code == "context_length_exceeded"
