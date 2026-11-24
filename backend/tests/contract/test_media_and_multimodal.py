"""Unit & contract tests for US5: image, audio, video decoding and temp cleanup."""

from __future__ import annotations

import base64
import io
import json
import tempfile
import wave
from pathlib import Path

import av
from fastapi.testclient import TestClient
from PIL import Image

from backend.app.config import Settings
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app


def _make_png_data_uri() -> str:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), color=(255, 0, 0)).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def _make_wav_b64() -> str:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(16000)
        wf.writeframes(b"\x00\x00" * 160)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _make_mp4_data_uri() -> str:
    buf = io.BytesIO()
    with av.open(buf, mode="w", format="mp4") as container:
        stream = container.add_stream("mpeg4", rate=2)
        stream.width = 16
        stream.height = 16
        stream.pix_fmt = "yuv420p"
        for _ in range(3):
            frame = av.VideoFrame.from_image(Image.new("RGB", (16, 16), color=(0, 128, 255)))
            for packet in stream.encode(frame):
                container.mux(packet)
        for packet in stream.encode():
            container.mux(packet)
    return "data:video/mp4;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def test_multimodal_image_audio_video_and_no_temp_leaks(tmp_path: Path, fake_engine) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "gemma-4-mm.litertlm").write_bytes(b"fake")
    (mdir / "gemma-4-mm.json").write_text(
        json.dumps({"text": True, "vision": True, "audio": True, "video": True}),
        encoding="utf-8",
    )
    cfg = Settings(
        litert_models_dir=mdir,
        litert_cache_dir=tmp_path / "cache",
        litert_backend="cpu",
        require_api_auth=False,
    )
    manager = EngineManager(cfg, engine_factory=lambda *_args: fake_engine)
    app = create_app(settings=cfg, engine_manager=manager, start_background_load=True)

    before_dirs = set(Path(tempfile.gettempdir()).glob("berkelium-media-*"))
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-mm",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": "Describe these."},
                            {"type": "image_url", "image_url": {"url": _make_png_data_uri()}},
                            {
                                "type": "input_audio",
                                "input_audio": {"data": _make_wav_b64(), "format": "wav"},
                            },
                            {"type": "video_url", "video_url": {"url": _make_mp4_data_uri()}},
                        ],
                    }
                ],
            },
        )
        assert resp.status_code == 200
    after_dirs = set(Path(tempfile.gettempdir()).glob("berkelium-media-*"))
    assert after_dirs == before_dirs


def test_capability_mismatch_returns_400(client: TestClient) -> None:
    resp = client.post(
        "/v1/chat/completions",
        json={
            "model": "gemma-4-test",
            "messages": [
                {
                    "role": "user",
                    "content": [{"type": "image_url", "image_url": {"url": _make_png_data_uri()}}],
                }
            ],
        },
    )
    assert resp.status_code == 400
    assert resp.json()["error"]["code"] == "unsupported_modality"


def test_oversized_media_returns_413(tmp_path: Path, fake_engine) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "gemma-4-mm.litertlm").write_bytes(b"fake")
    (mdir / "gemma-4-mm.json").write_text(json.dumps({"vision": True}), encoding="utf-8")
    cfg = Settings(
        litert_models_dir=mdir,
        litert_cache_dir=tmp_path / "cache",
        litert_backend="cpu",
        max_media_bytes=32,
        require_api_auth=False,
    )
    manager = EngineManager(cfg, engine_factory=lambda *_args: fake_engine)
    app = create_app(settings=cfg, engine_manager=manager, start_background_load=True)
    with TestClient(app) as tc:
        resp = tc.post(
            "/v1/chat/completions",
            json={
                "model": "gemma-4-mm",
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            {"type": "image_url", "image_url": {"url": _make_png_data_uri()}}
                        ],
                    }
                ],
            },
        )
        assert resp.status_code == 413
        assert resp.json()["error"]["code"] == "media_too_large"
