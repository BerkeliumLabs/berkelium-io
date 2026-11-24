"""Leak test verifying zero leftover temp directories across 100 multimodal requests."""

from __future__ import annotations

import base64
import io
import json
import tempfile
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from backend.app.config import Settings
from backend.app.engine.manager import EngineManager
from backend.app.factory import create_app


def test_100_sequential_multimodal_requests_leave_no_temp_files(
    tmp_path: Path, fake_engine
) -> None:
    mdir = tmp_path / "models"
    mdir.mkdir()
    (mdir / "gemma-4-mm.litertlm").write_bytes(b"fake")
    (mdir / "gemma-4-mm.json").write_text(json.dumps({"vision": True}), encoding="utf-8")

    buf = io.BytesIO()
    Image.new("RGB", (4, 4), color=(10, 20, 30)).save(buf, format="PNG")
    data_uri = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")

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
        for _ in range(100):
            resp = tc.post(
                "/v1/chat/completions",
                json={
                    "model": "gemma-4-mm",
                    "messages": [
                        {
                            "role": "user",
                            "content": [{"type": "image_url", "image_url": {"url": data_uri}}],
                        }
                    ],
                },
            )
            assert resp.status_code == 200
    after_dirs = set(Path(tempfile.gettempdir()).glob("berkelium-media-*"))
    assert after_dirs == before_dirs
