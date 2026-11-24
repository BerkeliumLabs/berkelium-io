"""Multimodal input decoding (image, audio, video) with bounded limits and temp cleanup."""

from __future__ import annotations

import base64
import binascii
import contextlib
import io
import logging
import shutil
import tempfile
import wave
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import av
import httpx
import litert_lm
from PIL import Image

from backend.app.config import Settings
from backend.app.core.errors import OpenAIError
from backend.app.engine.registry import ModelCapabilities

logger = logging.getLogger("berkelium.services.media")


def _decode_data_uri(uri: str, max_bytes: int, param: str) -> bytes:
    if not uri.startswith("data:"):
        raise OpenAIError("Invalid data URI.", status_code=400, param=param, code="invalid_media")
    header, _, b64_data = uri.partition(",")
    if ";base64" not in header or not b64_data:
        raise OpenAIError(
            "Data URI must be base64-encoded.",
            status_code=400,
            param=param,
            code="invalid_media",
        )
    if (len(b64_data) * 3) // 4 > max_bytes:
        raise OpenAIError(
            f"Media payload exceeds maximum size of {max_bytes} bytes.",
            status_code=413,
            param=param,
            code="media_too_large",
        )
    try:
        raw = base64.b64decode(b64_data, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise OpenAIError(
            f"Malformed base64 media payload: {exc}",
            status_code=400,
            param=param,
            code="invalid_media",
        ) from exc
    if len(raw) > max_bytes:
        raise OpenAIError(
            f"Media payload exceeds maximum size of {max_bytes} bytes.",
            status_code=413,
            param=param,
            code="media_too_large",
        )
    return raw


async def _fetch_url_bytes(url: str, settings: Settings, param: str) -> bytes:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise OpenAIError(
            f"Unsupported media URL scheme '{parsed.scheme}'. Use http(s) or data URI.",
            status_code=400,
            param=param,
            code="invalid_media",
        )
    try:
        async with (
            httpx.AsyncClient(
                timeout=settings.media_fetch_timeout_seconds,
                follow_redirects=True,
            ) as client,
            client.stream("GET", url) as resp,
        ):
            if resp.status_code >= 400:
                raise OpenAIError(
                    f"Failed to fetch media URL (HTTP {resp.status_code}).",
                    status_code=400,
                    param=param,
                    code="invalid_media",
                )
            content_len = resp.headers.get("content-length")
            if content_len and int(content_len) > settings.max_media_bytes:
                raise OpenAIError(
                    f"Remote media exceeds maximum size of {settings.max_media_bytes} bytes.",
                    status_code=413,
                    param=param,
                    code="media_too_large",
                )
            buf = bytearray()
            async for chunk in resp.aiter_bytes(65536):
                buf.extend(chunk)
                if len(buf) > settings.max_media_bytes:
                    raise OpenAIError(
                        f"Remote media exceeds maximum size of {settings.max_media_bytes} bytes.",
                        status_code=413,
                        param=param,
                        code="media_too_large",
                    )
            return bytes(buf)
    except OpenAIError:
        raise
    except Exception as exc:
        raise OpenAIError(
            f"Could not fetch media URL: {exc}",
            status_code=400,
            param=param,
            code="invalid_media",
        ) from exc


async def _resolve_url_or_data(url: str, settings: Settings, param: str) -> bytes:
    if url.startswith("data:"):
        return _decode_data_uri(url, settings.max_media_bytes, param)
    return await _fetch_url_bytes(url, settings, param)


def _normalize_image_bytes(raw: bytes, param: str) -> bytes:
    try:
        with Image.open(io.BytesIO(raw)) as img:
            rgb = img.convert("RGB")
            out = io.BytesIO()
            rgb.save(out, format="JPEG", quality=90)
            return out.getvalue()
    except Exception as exc:
        raise OpenAIError(
            f"Invalid or corrupt image payload: {exc}",
            status_code=400,
            param=param,
            code="invalid_media",
        ) from exc


def _decode_video_bytes(raw: bytes, max_frames: int, param: str) -> list[Any]:
    """Decode video bytes into sampled JPEG ``ImageBytes`` and optional WAV ``AudioBytes``."""
    temp_dir = Path(tempfile.mkdtemp(prefix="berkelium-media-"))
    video_path = temp_dir / "input.mp4"
    parts: list[Any] = []
    container: Any = None
    try:
        video_path.write_bytes(raw)
        container = av.open(str(video_path))
        if not container.streams.video:
            raise OpenAIError(
                "Video contains no video stream.",
                status_code=400,
                param=param,
                code="invalid_media",
            )

        vstream = container.streams.video[0]
        total = vstream.frames or 0
        raw_frames: list[Image.Image] = []
        for frame in container.decode(video=0):
            raw_frames.append(frame.to_image())
            if total == 0 and len(raw_frames) >= max_frames * 4:
                break

        if not raw_frames:
            raise OpenAIError(
                "Video contained zero decodable frames.",
                status_code=400,
                param=param,
                code="invalid_media",
            )

        step = max(1, len(raw_frames) // max_frames)
        sampled = raw_frames[::step][:max_frames]
        for img in sampled:
            buf = io.BytesIO()
            img.convert("RGB").save(buf, format="JPEG", quality=85)
            parts.append(litert_lm.Content.ImageBytes(buf.getvalue()))

        if container.streams.audio:
            container.seek(0)
            resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
            pcm_chunks: list[bytes] = []
            for aframe in container.decode(audio=0):
                for resampled in resampler.resample(aframe):
                    pcm_chunks.append(bytes(resampled.planes[0]))
            if pcm_chunks:
                wav_buf = io.BytesIO()
                with wave.open(wav_buf, "wb") as wf:
                    wf.setnchannels(1)
                    wf.setsampwidth(2)
                    wf.setframerate(16000)
                    wf.writeframes(b"".join(pcm_chunks))
                parts.append(litert_lm.Content.AudioBytes(wav_buf.getvalue()))
        return parts
    except OpenAIError:
        raise
    except Exception as exc:
        raise OpenAIError(
            f"Could not decode video payload: {exc}",
            status_code=400,
            param=param,
            code="invalid_media",
        ) from exc
    finally:
        if container is not None:
            with contextlib.suppress(Exception):
                container.close()
        shutil.rmtree(temp_dir, ignore_errors=True)


async def build_multimodal_contents(
    content: str | list[dict[str, Any]] | None,
    capabilities: ModelCapabilities,
    settings: Settings,
    *,
    param_prefix: str = "messages",
) -> litert_lm.Contents:
    """Convert OpenAI string or multimodal array content into ``litert_lm.Contents``."""
    if content is None:
        return litert_lm.Contents.empty()
    if isinstance(content, str):
        return litert_lm.Contents.of(content)

    parts: list[Any] = []
    for idx, item in enumerate(content):
        ptype = item.get("type")
        param = f"{param_prefix}.content[{idx}]"
        if ptype == "text":
            txt = item.get("text")
            if isinstance(txt, str):
                parts.append(litert_lm.Content.Text(txt))
        elif ptype == "image_url":
            if not capabilities.vision:
                raise OpenAIError(
                    "Active model does not support vision/image inputs.",
                    status_code=400,
                    param=param,
                    code="unsupported_modality",
                )
            img_obj = item.get("image_url") or {}
            url = img_obj.get("url") if isinstance(img_obj, dict) else None
            if not isinstance(url, str) or not url:
                raise OpenAIError("image_url.url is required.", status_code=400, param=param)
            raw = await _resolve_url_or_data(url, settings, param)
            parts.append(litert_lm.Content.ImageBytes(_normalize_image_bytes(raw, param)))
        elif ptype == "input_audio":
            if not capabilities.audio:
                raise OpenAIError(
                    "Active model does not support audio inputs.",
                    status_code=400,
                    param=param,
                    code="unsupported_modality",
                )
            audio_obj = item.get("input_audio") or {}
            b64_data = audio_obj.get("data") if isinstance(audio_obj, dict) else None
            if not isinstance(b64_data, str) or not b64_data:
                raise OpenAIError("input_audio.data is required.", status_code=400, param=param)
            raw = _decode_data_uri(
                f"data:audio/wav;base64,{b64_data}"
                if not b64_data.startswith("data:")
                else b64_data,
                settings.max_media_bytes,
                param,
            )
            parts.append(litert_lm.Content.AudioBytes(raw))
        elif ptype == "video_url":
            if not (capabilities.video or capabilities.vision):
                raise OpenAIError(
                    "Active model does not support video inputs.",
                    status_code=400,
                    param=param,
                    code="unsupported_modality",
                )
            vid_obj = item.get("video_url") or {}
            url = vid_obj.get("url") if isinstance(vid_obj, dict) else None
            if not isinstance(url, str) or not url:
                raise OpenAIError("video_url.url is required.", status_code=400, param=param)
            raw = await _resolve_url_or_data(url, settings, param)
            parts.extend(_decode_video_bytes(raw, settings.max_video_frames, param))
        else:
            raise OpenAIError(
                f"Unsupported content part type '{ptype}'.",
                status_code=400,
                param=param,
                code="invalid_content_part",
            )

    return litert_lm.Contents.of(*parts) if parts else litert_lm.Contents.empty()
