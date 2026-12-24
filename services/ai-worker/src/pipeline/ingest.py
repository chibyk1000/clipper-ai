from __future__ import annotations

import base64
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from ..ffmpeg_utils import VideoMetadata, probe_video, resolve_ffmpeg_binaries
from ..storage import StorageClient


@dataclass
class IngestedSource:
    local_video_path: Path
    metadata: VideoMetadata
    is_audio_only_proxy: bool = False
    source_url: Optional[str] = None


def _run_yt_dlp(args: list[str]) -> subprocess.CompletedProcess:
    cmd = [sys.executable, "-m", "yt_dlp", *args]
    return subprocess.run(cmd, capture_output=True, text=True, check=True)


def ingest_source_media(
    source_type: str,
    source_url: Optional[str],
    source_r2_key: Optional[str],
    work_dir: Path,
    storage: StorageClient,
    max_height: int = 1080,
) -> IngestedSource:
    """
    Ingest video from:
    - Direct browser upload (from R2 / local storage)
    - Kick, Twitch, YouTube, Rumble, or direct HLS/MP4 URLs via yt-dlp / FFmpeg
    """
    work_dir.mkdir(parents=True, exist_ok=True)

    if source_r2_key and storage.exists(source_r2_key):
        ext = Path(source_r2_key).suffix or ".mp4"
        dest = work_dir / f"source{ext}"
        storage.download_file(source_r2_key, dest)
        meta = probe_video(dest)
        return IngestedSource(local_video_path=dest, metadata=meta, is_audio_only_proxy=False)

    if not source_url:
        raise ValueError("Project has neither source_r2_key nor source_url")

    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    dest = work_dir / "source_stream.mp4"

    # For Kick / Twitch / YouTube / Rumble URLs:
    # Download a clean H.264/AAC MP4 (capped at 1080p60 for fast clipping; for live URLs captures a 90s buffer)
    yt_args = [
        "--ffmpeg-location",
        str(Path(ffmpeg_bin).parent),
        "--no-playlist",
        "--concurrent-fragments",
        "4",
        "-f",
        f"bestvideo[height<={max_height}][ext=mp4]+bestaudio[ext=m4a]/best[height<={max_height}][ext=mp4]/best",
        "--merge-output-format",
        "mp4",
        "-o",
        str(dest),
    ]

    # Modern yt-dlp requires a JS runtime (deno preferred, node fallback) + EJS solver
    deno_bin = shutil.which("deno")
    node_bin = shutil.which("node")
    if deno_bin:
        yt_args.extend(["--js-runtimes", f"deno:{deno_bin}", "--remote-components", "ejs:github"])
    elif node_bin:
        yt_args.extend(["--js-runtimes", f"node:{node_bin}", "--remote-components", "ejs:github"])

    # Optional cookies.txt (base64-encoded in YOUTUBE_COOKIES_B64) for cloud IP YouTube downloads
    cookies_b64 = os.getenv("YOUTUBE_COOKIES_B64", "").strip()
    if cookies_b64:
        try:
            cookies_path = work_dir / "cookies.txt"
            cookies_path.write_bytes(base64.b64decode(cookies_b64))
            yt_args.extend(["--cookies", str(cookies_path)])
        except Exception:
            pass

    if source_type in ("kick_live", "twitch_live"):
        # Capture a live rolling window (90s) when a user submits an active live channel URL on-demand
        yt_args.extend(["--downloader", "ffmpeg", "--downloader-args", "ffmpeg_i:-t 90"])

    yt_args.append(source_url)

    try:
        _run_yt_dlp(yt_args)
    except subprocess.CalledProcessError as exc:
        err = (exc.stderr or exc.stdout or str(exc)).strip()
        # Keep the tail of stderr so actual ERROR: lines aren't hidden behind WARNING: lines
        err_tail = err[-450:] if len(err) > 450 else err
        raise RuntimeError(
            f"Failed to ingest stream from {source_type} ({source_url}). "
            f"Details: {err_tail}"
        ) from exc

    if not dest.exists():
        # yt-dlp sometimes appends an extension; locate generated file
        candidates = list(work_dir.glob("source_stream.*"))
        if not candidates:
            raise RuntimeError(f"yt-dlp completed but no media file was written for {source_url}")
        dest = candidates[0]

    meta = probe_video(dest)
    return IngestedSource(
        local_video_path=dest,
        metadata=meta,
        is_audio_only_proxy=False,
        source_url=source_url,
    )


def fetch_targeted_hls_segment(
    source_url: str,
    start_ms: int,
    end_ms: int,
    out_path: Path,
) -> Path:
    """
    Targeted HLS/HTTP byte-range fetch for multi-hour Kick/Twitch VODs:
    Uses FFmpeg fast input seeking (-ss before -i) so only the winning clip window
    is downloaded in full resolution.
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    duration_s = max(1.0, (end_ms - start_ms) / 1000.0)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-ss",
            f"{start_ms / 1000.0:.3f}",
            "-i",
            source_url,
            "-t",
            f"{duration_s:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-c:a",
            "aac",
            str(out_path),
        ],
        capture_output=True,
        check=True,
    )
    return out_path
