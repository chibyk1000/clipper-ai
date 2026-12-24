from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Tuple


@lru_cache(maxsize=1)
def resolve_ffmpeg_binaries() -> Tuple[str, str]:
    """Resolve (ffmpeg, ffprobe) binary paths from env, system PATH, or static_ffmpeg."""
    env_ffmpeg = os.getenv("FFMPEG_BIN")
    env_ffprobe = os.getenv("FFPROBE_BIN")
    if env_ffmpeg and env_ffprobe:
        return env_ffmpeg, env_ffprobe

    sys_ffmpeg = shutil.which("ffmpeg")
    sys_ffprobe = shutil.which("ffprobe")
    if sys_ffmpeg and sys_ffprobe:
        return sys_ffmpeg, sys_ffprobe

    try:
        from static_ffmpeg import run as static_run  # type: ignore

        ffmpeg_path, ffprobe_path = static_run.get_or_fetch_platform_executables_else_raise()
        return ffmpeg_path, ffprobe_path
    except Exception as exc:  # pragma: no cover
        raise RuntimeError(
            "FFmpeg/FFprobe not found. Install system ffmpeg or static-ffmpeg."
        ) from exc


@lru_cache(maxsize=1)
def ffmpeg_has_filter(filter_name: str) -> bool:
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    proc = subprocess.run(
        [ffmpeg_bin, "-hide_banner", "-filters"],
        capture_output=True,
        text=True,
        check=False,
    )
    return f" {filter_name} " in proc.stdout


@dataclass
class VideoMetadata:
    duration_ms: int
    width: int
    height: int
    fps: float
    has_audio: bool


def probe_video(path: Path | str) -> VideoMetadata:
    _, ffprobe_bin = resolve_ffmpeg_binaries()
    proc = subprocess.run(
        [
            ffprobe_bin,
            "-v",
            "error",
            "-print_format",
            "json",
            "-show_format",
            "-show_streams",
            str(path),
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    data = json.loads(proc.stdout)
    streams = data.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not v_stream:
        raise ValueError(f"No video stream found in {path}")

    raw_duration = (
        data.get("format", {}).get("duration")
        or v_stream.get("duration")
        or "0"
    )
    duration_ms = max(0, int(float(raw_duration) * 1000))

    fps_str = v_stream.get("avg_frame_rate") or v_stream.get("r_frame_rate") or "30/1"
    if "/" in fps_str:
        num, den = fps_str.split("/", 1)
        fps = float(num) / max(1.0, float(den))
    else:
        fps = float(fps_str)

    return VideoMetadata(
        duration_ms=duration_ms,
        width=int(v_stream.get("width", 1920)),
        height=int(v_stream.get("height", 1080)),
        fps=round(fps, 2) if fps > 0 else 30.0,
        has_audio=a_stream is not None,
    )


def extract_audio_wav(video_path: Path | str, out_wav: Path | str) -> Path:
    """Extract 16kHz mono PCM WAV for ASR and audio hype DSP."""
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    out_path = Path(out_wav)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-i",
            str(video_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "pcm_s16le",
            str(out_path),
        ],
        capture_output=True,
        check=True,
    )
    return out_path


def generate_synthetic_stream_video(out_path: Path | str, duration_sec: int = 24) -> Path:
    """
    Generate a realistic 16:9 simulated Kick/Twitch stream clip (1280x720) with:
    - Animated gameplay background
    - Top-right streamer facecam box
    - Dynamic audio with quiet regions, speech-like modulation, and loud hype spikes
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    # Video: animated gameplay (testsrc2) + corner facecam overlay box
    # Audio: modulates volume so seconds 5-8 and 15-18 have strong hype spikes & pauses in between
    v_filter = (
        f"testsrc2=size=1280x720:rate=30:duration={duration_sec}[bg];"
        f"smptebars=size=320x210:rate=30:duration={duration_sec}[cam];"
        f"[bg][cam]overlay=x=930:y=30:shortest=1,format=yuv420p[v]"
    )
    a_expr = (
        "0.08*sin(2*PI*220*t)"
        "+0.55*between(t,4.5,7.2)*sin(2*PI*660*t)"
        "+0.65*between(t,14.5,17.5)*sin(2*PI*520*t)"
        "+0.02*sin(2*PI*110*t)"
    )
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-filter_complex",
            f"{v_filter};aevalsrc='{a_expr}':s=48000:d={duration_sec}[a]",
            "-map",
            "[v]",
            "-map",
            "[a]",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(target),
        ],
        capture_output=True,
        check=True,
    )
    return target


def generate_starter_meme_video(
    out_path: Path | str,
    label: str,
    bg_hex: str = "111827",
    accent_hex: str = "FACC15",
    duration_sec: float = 1.8,
    greenscreen: bool = False,
    tone_hz: int = 180,
) -> Path:
    """
    Generate a crisp playable starter meme video clip (1080x1920 or 640x640)
    with punchy audio SFX so the AI Meme Compositor works out-of-the-box.
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    target = Path(out_path)
    target.parent.mkdir(parents=True, exist_ok=True)

    size = "720x720" if greenscreen else "1080x1920"
    bg_color = "0x00FF00" if greenscreen else f"0x{bg_hex}"
    safe_label = label.replace(":", " ").replace("'", "").upper()

    if ffmpeg_has_filter("drawtext"):
        # Bold kinetic badge in center (works on both solid cutaway and chroma green screen)
        box_part = (
            f"drawbox=x=80:y=ih/2-110:w=iw-160:h=220:color=0x{accent_hex}@0.95:t=fill,"
            f"drawtext=text='{safe_label}':fontcolor=0x09090B:fontsize=54:"
            f"x=(w-text_w)/2:y=(h-text_h)/2"
        )
        v_chain = f"color=c={bg_color}:s={size}:r=30:d={duration_sec},{box_part},format=yuv420p[v]"
    else:
        v_chain = (
            f"color=c={bg_color}:s={size}:r=30:d={duration_sec},"
            f"drawbox=x=120:y=ih/2-140:w=iw-240:h=280:color=0x{accent_hex}@0.95:t=fill,"
            f"format=yuv420p[v]"
        )

    # Punchy bass drop / boom SFX envelope
    a_expr = f"0.55*exp(-2.4*t)*sin(2*PI*({tone_hz}+90*exp(-5*t))*t)"
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-filter_complex",
            f"{v_chain};aevalsrc='{a_expr}':s=48000:d={duration_sec}[a]",
            "-map",
            "[v]",
            "-map",
            "[a]",
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(target),
        ],
        capture_output=True,
        check=True,
    )
    return target
