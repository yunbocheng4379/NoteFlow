import os
import subprocess
from pathlib import Path
from uuid import uuid4

from app.downloaders.base import Downloader
from app.enmus.note_enums import DownloadQuality
from app.models.audio_model import AudioDownloadResult
from app.utils.note_uploads import MEDIA_PREFIX, media_input_args, probe_media, resolve_media_file


class LocalDownloader(Downloader):
    def __init__(self, user_id: int | None = None):
        super().__init__()
        self.user_id = user_id

    def download_video(self, video_url: str, output_dir: str | None = None) -> str:
        return str(resolve_media_file(video_url, self.user_id))

    def download(
        self,
        video_url: str,
        output_dir: str | None = None,
        quality: DownloadQuality = "fast",
        need_video: bool = False,
        skip_download: bool = False,
    ) -> AudioDownloadResult:
        path = resolve_media_file(video_url, self.user_id)
        duration, has_video = probe_media(path)
        private = video_url.startswith(MEDIA_PREFIX)
        title_path = path.with_suffix(".title")
        title = title_path.read_text(encoding="utf-8") if private else path.stem
        video_id = path.parent.name if private else path.stem
        audio_path = None
        cover_url = None

        if not skip_download:
            directory = Path(output_dir) if output_dir else Path("data/local_audio")
            directory.mkdir(parents=True, exist_ok=True)
            audio_path = directory / f"{uuid4().hex}.mp3"
            ffmpeg = os.getenv("FFMPEG_BIN_PATH") or "ffmpeg"
            try:
                subprocess.run(
                    [
                        ffmpeg, "-v", "error", *media_input_args(path), "-i", str(path),
                        "-vn", "-acodec", "libmp3lame", str(audio_path),
                    ],
                    capture_output=True, check=True,
                )
            except (OSError, subprocess.SubprocessError):
                audio_path.unlink(missing_ok=True)
                raise

            if has_video and not private:
                from app.utils.video_helper import save_cover_to_static

                cover_path = directory / f"{video_id}_cover.jpg"
                try:
                    subprocess.run(
                        [
                            ffmpeg, "-v", "error", "-y", *media_input_args(path), "-i", str(path),
                            "-frames:v", "1", str(cover_path),
                        ],
                        capture_output=True, check=True,
                    )
                    cover_url = save_cover_to_static(str(cover_path))
                except (OSError, subprocess.SubprocessError):
                    pass
                finally:
                    cover_path.unlink(missing_ok=True)

        return AudioDownloadResult(
            file_path=str(audio_path) if audio_path else "",
            title=title,
            duration=duration,
            cover_url=cover_url,
            platform="local",
            video_id=video_id,
            raw_info={},
            video_path=str(path) if need_video and has_video and not private else None,
        )
