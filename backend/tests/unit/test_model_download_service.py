"""Unit tests for ModelManagementService (User Story 1: download streaming & validation)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock

import pytest

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.engine.manager import EngineStatus
from backend.app.schemas.models import DownloadRequest
from backend.app.services.model_download import ModelManagementService


def _make_service(tmp_path: Path) -> ModelManagementService:
    models_dir = tmp_path / "models"
    cache_dir = tmp_path / "cache"
    models_dir.mkdir(parents=True, exist_ok=True)
    settings = Settings(litert_models_dir=models_dir, litert_cache_dir=cache_dir)
    manager = MagicMock()
    manager.status = EngineStatus(state="no_model", active_model=None)
    manager.active_descriptor = None
    return ModelManagementService(settings=settings, engine_manager=manager)


class _DummyRequest:
    def __init__(self, *, disconnected: bool = False) -> None:
        self._disconnected = disconnected

    async def is_disconnected(self) -> bool:
        return self._disconnected


def _parse_sse_events(lines: list[str]) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    for line in lines:
        if line.startswith("data: "):
            events.append(json.loads(line[len("data: ") :]))
    return events


async def test_stream_download_single_file_emits_progress_and_completed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = _make_service(tmp_path)

    def fake_hf_hub_download(**kwargs: Any) -> str:
        tqdm_cls = kwargs["tqdm_class"]
        bar = tqdm_cls(total=200, desc="gemma.litertlm")
        bar.update(100)
        bar.update(100)
        bar.close()
        out = Path(kwargs["local_dir"]) / kwargs["filename"]
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(b"weights")
        return str(out)

    monkeypatch.setattr("backend.app.services.model_download.hf_hub_download", fake_hf_hub_download)

    req = DownloadRequest(repo_id="google/gemma-4", filename="gemma.litertlm")
    lines = [line async for line in service.stream_download(_DummyRequest(), req)]  # type: ignore[arg-type]
    events = _parse_sse_events(lines)

    assert events[0]["event"] == "started"
    assert events[0]["status"] == "starting"
    progress_events = [e for e in events if e["event"] == "progress"]
    assert len(progress_events) >= 2
    assert progress_events[-1]["downloaded_bytes"] == 200
    assert progress_events[-1]["total_bytes"] == 200
    assert progress_events[-1]["percent"] == 100.0
    assert events[-1]["event"] == "completed"
    assert events[-1]["status"] == "completed"
    assert (service.models_dir / "gemma.litertlm").is_file()


async def test_stream_download_snapshot_creates_repo_subdir(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = _make_service(tmp_path)

    def fake_snapshot_download(**kwargs: Any) -> str:
        tqdm_cls = kwargs["tqdm_class"]
        bar = tqdm_cls(total=50, desc="config.json")
        bar.update(50)
        bar.close()
        local_dir = Path(kwargs["local_dir"])
        local_dir.mkdir(parents=True, exist_ok=True)
        (local_dir / "config.json").write_text("{}", encoding="utf-8")
        return str(local_dir)

    monkeypatch.setattr("backend.app.services.model_download.snapshot_download", fake_snapshot_download)

    req = DownloadRequest(repo_id="google/gemma-4")
    lines = [line async for line in service.stream_download(_DummyRequest(), req)]  # type: ignore[arg-type]
    events = _parse_sse_events(lines)

    assert events[0]["event"] == "started"
    assert events[-1]["event"] == "completed"
    assert (service.models_dir / "google--gemma-4" / "config.json").is_file()


async def test_stream_download_redacts_token_on_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = _make_service(tmp_path)
    secret = "hf_super_secret_token_12345"

    def fake_hf_hub_download(**_kwargs: Any) -> str:
        raise RuntimeError(f"401 Unauthorized for token {secret}")

    monkeypatch.setattr("backend.app.services.model_download.hf_hub_download", fake_hf_hub_download)

    req = DownloadRequest(repo_id="google/private-model", filename="m.litertlm", token=secret)  # type: ignore[arg-type]
    lines = [line async for line in service.stream_download(_DummyRequest(), req)]  # type: ignore[arg-type]
    events = _parse_sse_events(lines)

    assert events[-1]["event"] == "error"
    assert secret not in (events[-1]["error"] or "")
    assert "***" in (events[-1]["error"] or "")


async def test_stream_download_rejects_duplicate_active_download(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    service = _make_service(tmp_path)
    started = asyncio.Event()
    release = asyncio.Event()

    def slow_download(**kwargs: Any) -> str:
        loop.call_soon_threadsafe(started.set)
        while not release.is_set():
            pass
        out = Path(kwargs["local_dir"]) / kwargs["filename"]
        out.write_bytes(b"x")
        return str(out)

    loop = asyncio.get_running_loop()
    monkeypatch.setattr("backend.app.services.model_download.hf_hub_download", slow_download)

    req = DownloadRequest(repo_id="google/gemma-4", filename="gemma.litertlm")

    async def consume_first() -> list[str]:
        return [line async for line in service.stream_download(_DummyRequest(), req)]  # type: ignore[arg-type]

    task = asyncio.create_task(consume_first())
    await asyncio.wait_for(started.wait(), timeout=2.0)

    with pytest.raises(OpenAIError) as exc_info:
        async for _ in service.stream_download(_DummyRequest(), req):  # type: ignore[arg-type]
            pass
    assert exc_info.value.status_code == 409

    release.set()
    await asyncio.wait_for(task, timeout=2.0)


def test_list_downloaded_scans_files_and_dirs_and_excludes_cache(tmp_path: Path) -> None:
    service = _make_service(tmp_path)
    # Missing dir returns empty
    shutil_rm = service.models_dir
    shutil_rm.rmdir()
    assert service.list_downloaded() == []

    # Populated dir
    service.models_dir.mkdir(parents=True, exist_ok=True)
    (service.models_dir / "gemma.litertlm").write_bytes(b"12345")
    repo_dir = service.models_dir / "google--gemma-4"
    repo_dir.mkdir()
    (repo_dir / "weights.bin").write_bytes(b"abcdef")
    # Ignored artifacts
    (service.models_dir / ".cache").mkdir()
    (service.models_dir / ".cache" / "blob").write_bytes(b"x")
    (service.models_dir / "partial.incomplete").write_bytes(b"tmp")
    (service.models_dir / ".hidden").write_bytes(b"hid")

    service._engine_manager.status = EngineStatus(state="ready", active_model="gemma")
    items = service.list_downloaded()
    by_id = {item.id: item for item in items}

    assert set(by_id.keys()) == {"gemma.litertlm", "google--gemma-4"}
    assert by_id["gemma.litertlm"].size_bytes == 5
    assert by_id["gemma.litertlm"].is_directory is False
    assert by_id["gemma.litertlm"].loaded is True
    assert by_id["google--gemma-4"].size_bytes == 6
    assert by_id["google--gemma-4"].is_directory is True
    assert by_id["google--gemma-4"].loaded is False


def test_delete_model_file_dir_conflicts_and_traversal(tmp_path: Path) -> None:
    service = _make_service(tmp_path)
    model_file = service.models_dir / "unused.litertlm"
    model_file.write_bytes(b"data")
    model_dir = service.models_dir / "google--repo"
    model_dir.mkdir()
    (model_dir / "weights.bin").write_bytes(b"abc")

    # Delete file
    res_file = service.delete_model("unused.litertlm")
    assert res_file.deleted is True
    assert not model_file.exists()

    # Delete directory
    res_dir = service.delete_model("google--repo")
    assert res_dir.deleted is True
    assert not model_dir.exists()

    # Missing model -> 404
    with pytest.raises(OpenAIError) as missing_exc:
        service.delete_model("nonexistent.litertlm")
    assert missing_exc.value.status_code == 404

    # Loaded model -> 409
    loaded_file = service.models_dir / "active.litertlm"
    loaded_file.write_bytes(b"active")
    service._engine_manager.status = EngineStatus(state="ready", active_model="active")
    with pytest.raises(OpenAIError) as loaded_exc:
        service.delete_model("active.litertlm")
    assert loaded_exc.value.status_code == 409
    assert loaded_file.exists()

    # Actively downloading -> 409
    service._active_downloads.add("downloading.litertlm")
    with pytest.raises(OpenAIError) as dl_exc:
        service.delete_model("downloading.litertlm")
    assert dl_exc.value.status_code == 409

    # Path traversal -> 400
    for bad_id in ("..", "../secret", "sub/file", "a\\b"):
        with pytest.raises(OpenAIError) as bad_exc:
            service.delete_model(bad_id)
        assert bad_exc.value.status_code == 400
