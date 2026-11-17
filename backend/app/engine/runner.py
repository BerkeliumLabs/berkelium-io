"""Bounded concurrency gate and worker-thread bridge for LiteRT-LM inference."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from backend.app.core.errors import OpenAIError

logger = logging.getLogger("berkelium.engine.runner")


class EngineRunner:
    """Limits concurrent inference calls with a bounded wait queue and timeout."""

    def __init__(
        self, max_concurrency: int = 1, max_queue: int = 8, timeout: float = 300.0
    ) -> None:
        self._semaphore = asyncio.Semaphore(max_concurrency)
        self._max_queue = max_queue
        self._timeout = timeout
        self._waiting = 0

    @property
    def waiting_count(self) -> int:
        """Number of requests currently waiting for an inference slot."""
        return self._waiting

    @asynccontextmanager
    async def acquire_slot(self) -> AsyncIterator[None]:
        """Acquire an inference slot or fail fast with 429/504 OpenAI errors."""
        if self._semaphore.locked():
            if self._waiting >= self._max_queue:
                logger.warning(
                    "Inference queue full (%d/%d); rejecting request",
                    self._waiting,
                    self._max_queue,
                )
                raise OpenAIError(
                    "Server is busy handling maximum queued inference requests. Retry shortly.",
                    status_code=429,
                    error_type="rate_limit_exceeded",
                    code="rate_limit_exceeded",
                    headers={"Retry-After": "1"},
                )
            self._waiting += 1
            try:
                await asyncio.wait_for(self._semaphore.acquire(), timeout=self._timeout)
            except asyncio.TimeoutError as exc:
                raise OpenAIError(
                    f"Inference request timed out after {self._timeout:.0f}s waiting in queue.",
                    status_code=504,
                    error_type="server_error",
                    code="request_timeout",
                ) from exc
            finally:
                self._waiting -= 1
        else:
            await self._semaphore.acquire()

        try:
            yield
        finally:
            self._semaphore.release()
