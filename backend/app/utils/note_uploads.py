"""Private audio and video sources for note generation."""

import json
import math
import os
import re
import shutil
import subprocess
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile
from starlette.concurrency import run_in_threadpool

MEDIA_ROOT = Path("data/note_uploads")
MEDIA_PREFIX = "media://"
MAX_UPLOAD_BYTES = int(os.getenv("NOTE_MEDIA_MAX_BYTES", str(200 * 1024 * 1024)))
DEMUXERS = {
    ".mp4": "mov", ".mov": "mov", ".m4v": "mov", ".m4a": "mov", ".3gp": "mov",
    ".mp3": "mp3", ".wav": "wav", ".aac": "aac", ".flac": "flac",
    ".ogg": "ogg", ".opus": "ogg", ".webm": "matroska", ".mkv": "matroska",
    ".amr": "amr", ".avi": "avi",
}


def resolve_media_file(source: str, user_id: int | None) -> Path:
    if source.startswith(MEDIA_PREFIX):
        filename = source.removeprefix(MEDIA_PREFIX)
        if user_id is None or not re.fullmatch(r"[a-f0-9]{32}/source\.[a-z0-9]+", filename):
            raise ValueError("本地文件不存在，请重新选择")
        path = MEDIA_ROOT / str(user_id) / filename
    elif re.fullmatch(r"/uploads/[a-f0-9]{32}\.[a-z0-9]+", source):
        path = Path(source.lstrip("/"))
    else:
        raise ValueError("请先通过 NoteFlow 上传本地文件")

    if path.suffix not in DEMUXERS or not path.is_file():
        raise ValueError("本地文件不存在或格式不受支持，请重新选择")
    return path.resolve()


def media_input_args(path: Path) -> list[str]:
    return ["-protocol_whitelist", "file", "-f", DEMUXERS[path.suffix]]


def probe_media(path: Path) -> tuple[float, bool]:
    ffmpeg = os.getenv("FFMPEG_BIN_PATH")
    ffprobe = str(Path(ffmpeg).with_name("ffprobe")) if ffmpeg else "ffprobe"
    try:
        result = subprocess.run(
            [
                ffprobe, "-v", "error", *media_input_args(path),
                "-show_entries", "stream=codec_type:stream_disposition=attached_pic:format=duration",
                "-of", "json", str(path),
            ],
            capture_output=True, check=True, timeout=30,
        )
        metadata = json.loads(result.stdout)
    except (subprocess.SubprocessError, ValueError) as error:
        raise ValueError("无法读取音频或视频，请确认文件完整") from error

    streams = metadata.get("streams", [])
    if not any(stream["codec_type"] == "audio" for stream in streams):
        raise ValueError("文件没有可转写的音轨")
    raw_duration = metadata.get("format", {}).get("duration")
    duration = float(raw_duration) if raw_duration and raw_duration != "N/A" else 0
    has_video = any(
        stream["codec_type"] == "video" and not stream.get("disposition", {}).get("attached_pic")
        for stream in streams
    )
    return (max(0, duration) if math.isfinite(duration) else 0), has_video


async def store_media(file: UploadFile, user_id: int, original_name: str = "") -> dict:
    uploaded_name = Path(file.filename or "").name
    # Some WeChat album paths lose their extension during multipart upload.
    name = Path((original_name or uploaded_name).replace("\\", "/")).name
    extension = Path(name).suffix.lower()
    if extension not in DEMUXERS:
        raise ValueError("请选择受支持的音频或视频文件")
    if file.size is not None and file.size > MAX_UPLOAD_BYTES:
        raise ValueError(f"文件不能超过 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB")

    key = f"{uuid4().hex}/source{extension}"
    path = MEDIA_ROOT / str(user_id) / key
    path.parent.mkdir(parents=True, exist_ok=True)
    stored = False
    try:
        size = 0
        with path.open("xb") as output:
            while chunk := await file.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise ValueError(f"文件不能超过 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB")
                await run_in_threadpool(output.write, chunk)
        duration, _ = await run_in_threadpool(probe_media, path.resolve())
        title = Path(name).stem.strip()[:200] or "本地文件"
        path.with_suffix(".title").write_text(title, encoding="utf-8")
        stored = True
        return {"url": MEDIA_PREFIX + key, "title": title, "duration": duration}
    finally:
        if not stored:
            shutil.rmtree(path.parent, ignore_errors=True)
