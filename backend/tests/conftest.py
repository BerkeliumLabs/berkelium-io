"""Shared pytest fixtures including FakeEngine and FastAPI test clients."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import jwt
import litert_lm
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.core.auth import JWKSVerifier
from backend.app.engine.embedding_manager import EmbeddingEngineManager
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app


@dataclass
class FakeBenchmarkInfo:
    """Minimal BenchmarkInfo stand-in for token usage reporting."""

    last_prefill_token_count: int = 12
    last_decode_token_count: int = 8


class FakeConversation:
    """In-memory stand-in for ``litert_lm.Conversation``."""

    def __init__(self, engine: FakeEngine, **kwargs: Any) -> None:
        self.engine = engine
        self.create_kwargs = kwargs
        self.cancelled = False
        self.closed = False
        self.calls: list[tuple[Any, dict[str, Any]]] = []

    def send_message(self, message: Any, **kwargs: Any) -> litert_lm.Message:
        self.calls.append((message, kwargs))
        reply = self.engine.next_reply(message, self.create_kwargs, kwargs)
        if isinstance(reply, Exception):
            raise reply
        return reply

    def send_message_async(self, message: Any, **kwargs: Any) -> Iterator[litert_lm.Message]:
        self.calls.append((message, kwargs))
        for chunk in self.engine.next_stream(message, self.create_kwargs, kwargs):
            if self.cancelled:
                break
            if isinstance(chunk, Exception):
                raise chunk
            yield chunk

    def cancel_process(self) -> None:
        self.cancelled = True

    def get_benchmark_info(self) -> FakeBenchmarkInfo:
        return self.engine.benchmark_info

    def close(self) -> None:
        self.closed = True

    def __enter__(self) -> FakeConversation:
        return self

    def __exit__(self, *_args: Any) -> None:
        self.close()


class FakeEngine:
    """Configurable stand-in for ``litert_lm.Engine``."""

    def __init__(self) -> None:
        self.conversations: list[FakeConversation] = []
        self.closed = False
        self.benchmark_info = FakeBenchmarkInfo()
        self.reply_text = "Hello from FakeEngine!"
        self.thought_text: str | None = None
        self.tool_calls: list[litert_lm.ToolCall] = []
        self.stream_chunks: list[litert_lm.Message] | None = None
        self.reply_queue: list[litert_lm.Message | Exception] = []
        self.error_to_raise: Exception | None = None

    def create_conversation(self, **kwargs: Any) -> FakeConversation:
        conv = FakeConversation(self, **kwargs)
        self.conversations.append(conv)
        return conv

    def next_reply(
        self, _message: Any, _create_kwargs: dict[str, Any], _send_kwargs: dict[str, Any]
    ) -> litert_lm.Message | Exception:
        if self.reply_queue:
            return self.reply_queue.pop(0)
        if self.error_to_raise is not None:
            return self.error_to_raise
        channels = {"thought": self.thought_text} if self.thought_text else {}
        contents = (
            litert_lm.Contents.of(self.reply_text)
            if self.reply_text
            else litert_lm.Contents.empty()
        )
        return litert_lm.Message(
            role=litert_lm.Role.MODEL,
            contents=contents,
            tool_calls=self.tool_calls,
            channels=channels,
        )

    def next_stream(
        self, _message: Any, _create_kwargs: dict[str, Any], _send_kwargs: dict[str, Any]
    ) -> list[litert_lm.Message | Exception]:
        if self.stream_chunks is not None:
            return list(self.stream_chunks)
        chunks: list[litert_lm.Message | Exception] = []
        if self.thought_text:
            chunks.append(
                litert_lm.Message(
                    role=litert_lm.Role.MODEL,
                    contents=litert_lm.Contents.empty(),
                    channels={"thought": self.thought_text},
                )
            )
        if self.reply_text:
            midpoint = max(1, len(self.reply_text) // 2)
            chunks.append(
                litert_lm.Message(
                    role=litert_lm.Role.MODEL,
                    contents=litert_lm.Contents.of(self.reply_text[:midpoint]),
                )
            )
            chunks.append(
                litert_lm.Message(
                    role=litert_lm.Role.MODEL,
                    contents=litert_lm.Contents.of(self.reply_text[midpoint:]),
                )
            )
        if self.tool_calls:
            chunks.append(
                litert_lm.Message(
                    role=litert_lm.Role.MODEL,
                    contents=litert_lm.Contents.empty(),
                    tool_calls=self.tool_calls,
                )
            )
        if self.error_to_raise is not None:
            chunks.append(self.error_to_raise)
        return chunks

    def close(self) -> None:
        self.closed = True


@dataclass(frozen=True)
class FakeEmbeddingResult:
    """Minimal stand-in for ``litert_lm.EmbeddingResponse``."""

    embedding: list[float]


class FakeEmbeddingEngine:
    """Configurable stand-in for ``litert_lm.EmbeddingEngine``."""

    def __init__(self, native_dim: int = 8) -> None:
        self.native_dim = native_dim
        self.closed = False
        self.calls: list[tuple[Any, Any]] = []
        self.error_to_raise: Exception | None = None
        self.custom_vectors: list[list[float]] | None = None

    def compute_embedding(
        self, contents: Any, options: Any = None
    ) -> FakeEmbeddingResult:
        self.calls.append((contents, options))
        if self.error_to_raise is not None:
            raise self.error_to_raise
        if self.custom_vectors:
            idx = (len(self.calls) - 1) % len(self.custom_vectors)
            vec = list(self.custom_vectors[idx])
        else:
            # Deterministic non-zero unit-ish vector derived from text content.
            text = contents if isinstance(contents, str) else str(contents)
            seed = sum((i + 1) * ord(ch) for i, ch in enumerate(text)) or 1
            raw = [((seed * (j + 1)) % 97) + 1.0 for j in range(self.native_dim)]
            norm = sum(x * x for x in raw) ** 0.5
            vec = [x / norm for x in raw]
        output_size = getattr(options, "output_size", None)
        if isinstance(output_size, int) and output_size > 0 and output_size <= len(vec):
            vec = vec[:output_size]
            if getattr(options, "normalize", None):
                norm = sum(x * x for x in vec) ** 0.5
                if norm > 0:
                    vec = [x / norm for x in vec]
        return FakeEmbeddingResult(embedding=vec)

    def close(self) -> None:
        self.closed = True

    def __enter__(self) -> FakeEmbeddingEngine:
        return self

    def __exit__(self, *_args: Any) -> None:
        self.close()


@pytest.fixture
def models_dir(tmp_path: Path) -> Path:
    """Temporary models directory with one dummy ``gemma-4-test.litertlm`` file."""
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "gemma-4-test.litertlm").write_bytes(b"fake-litertlm")
    return mdir


@pytest.fixture
def test_settings(tmp_path: Path, models_dir: Path) -> Settings:
    """Settings pointing to temporary models and cache directories."""
    cdir = tmp_path / "cache"
    cdir.mkdir()
    return Settings(
        litert_models_dir=models_dir,
        litert_cache_dir=cdir,
        litert_backend="cpu",
        litert_mtp="off",
        analytics_db_path=tmp_path / "analytics.duckdb",
        log_level="INFO",
        require_api_auth=False,
    )


@pytest.fixture
def fake_engine() -> FakeEngine:
    """Fresh FakeEngine instance."""
    return FakeEngine()


@pytest.fixture
def app_with_fake_engine(
    test_settings: Settings, fake_engine: FakeEngine
) -> tuple[Any, FakeEngine]:
    """Create FastAPI app wired to FakeEngine via EngineManager."""
    manager = EngineManager(
        test_settings,
        engine_factory=lambda *_args: fake_engine,
    )
    app = create_app(settings=test_settings, engine_manager=manager, start_background_load=True)
    return app, fake_engine


@pytest.fixture
def fake_embedding_engine() -> FakeEmbeddingEngine:
    """Fresh FakeEmbeddingEngine instance."""
    return FakeEmbeddingEngine()


@pytest.fixture
def app_with_fake_engines(
    test_settings: Settings,
    fake_engine: FakeEngine,
    fake_embedding_engine: FakeEmbeddingEngine,
) -> tuple[Any, FakeEngine, FakeEmbeddingEngine]:
    """Create FastAPI app wired to both FakeEngine and FakeEmbeddingEngine."""
    (test_settings.litert_models_dir / "embeddinggemma-2-740m.litertlm").write_bytes(
        b"fake-embedding-litertlm"
    )
    manager = EngineManager(
        test_settings,
        engine_factory=lambda *_args: fake_engine,
    )
    emb_manager = EmbeddingEngineManager(
        test_settings,
        engine_factory=lambda *_args: fake_embedding_engine,
    )
    app = create_app(
        settings=test_settings,
        engine_manager=manager,
        embedding_manager=emb_manager,
        start_background_load=True,
    )
    return app, fake_engine, fake_embedding_engine


@pytest.fixture
def client(app_with_fake_engine: tuple[Any, FakeEngine]) -> Iterator[TestClient]:
    """FastAPI TestClient with lifespan active."""
    app, _ = app_with_fake_engine
    with TestClient(app) as tc:
        yield tc


@pytest.fixture(scope="session")
def jwt_keypair() -> tuple[rsa.RSAPrivateKey, rsa.RSAPublicKey]:
    """Ephemeral RSA keypair for offline BetterAuth JWT tests."""
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    return private_key, private_key.public_key()


@pytest.fixture
def make_jwt_token(
    jwt_keypair: tuple[rsa.RSAPrivateKey, rsa.RSAPublicKey],
) -> Callable[..., str]:
    """Factory returning signed BetterAuth-style JWTs for tests."""
    private_key, _ = jwt_keypair

    def _make(
        *,
        user_id: str = "user-1",
        email: str = "admin@berkelium.local",
        name: str = "Test User",
        role: str = "superadmin",
        issuer: str = "http://localhost:3000",
        audience: str = "berkelium-api",
        expires_delta: timedelta = timedelta(minutes=15),
    ) -> str:
        now = datetime.now(timezone.utc)
        payload = {
            "sub": user_id,
            "id": user_id,
            "email": email,
            "name": name,
            "role": role,
            "iss": issuer,
            "aud": audience,
            "iat": int(now.timestamp()),
            "exp": int((now + expires_delta).timestamp()),
        }
        return jwt.encode(payload, private_key, algorithm="RS256")

    return _make


@pytest.fixture
def mock_jwks(
    monkeypatch: pytest.MonkeyPatch,
    jwt_keypair: tuple[rsa.RSAPrivateKey, rsa.RSAPublicKey],
) -> None:
    """Patch JWKSVerifier.get_signing_key to use the ephemeral test public key."""
    _, public_key = jwt_keypair
    monkeypatch.setattr(
        JWKSVerifier,
        "get_signing_key",
        lambda _self, _token: public_key,
    )
