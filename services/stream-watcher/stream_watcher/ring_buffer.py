from __future__ import annotations

import shutil
import subprocess
import time
from pathlib import Path
from typing import List, Optional

from src.ffmpeg_utils import resolve_ffmpeg_binaries


class HlsRingBuffer:
    """
    Maintains a rolling circular buffer of live HLS stream segments on disk
    (e.g., 30 x 10s segments = 5 minutes of live history) so when a live chat/audio
    hype spike fires, we can immediately extract the exact [T-45s .. T+15s] MP4 clip
    without storing entire 10-hour live streams.
    """

    def __init__(
        self,
        buffer_dir: Path,
        segment_seconds: int = 10,
        wrap_count: int = 30,
    ) -> None:
        self.buffer_dir = Path(buffer_dir)
        self.segment_seconds = segment_seconds
        self.wrap_count = wrap_count
        self._proc: Optional[subprocess.Popen] = None

    def start_recording(self, hls_url: str) -> None:
        """Start FFmpeg segment muxer writing rolling TS chunks into buffer_dir."""
        self.stop_recording()
        self.buffer_dir.mkdir(parents=True, exist_ok=True)
        ffmpeg_bin, _ = resolve_ffmpeg_binaries()
        seg_pattern = str(self.buffer_dir / "seg_%03d.ts")

        cmd = [
            ffmpeg_bin,
            "-y",
            "-reconnect", "1",
            "-reconnect_streamed", "1",
            "-reconnect_delay_max", "5",
            "-i", hls_url,
            "-c", "copy",
            "-f", "segment",
            "-segment_time", str(self.segment_seconds),
            "-segment_wrap", str(self.wrap_count),
            "-reset_timestamps", "1",
            seg_pattern,
        ]
        self._proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    def stop_recording(self) -> None:
        if self._proc and self._proc.poll() is None:
            self._proc.terminate()
            try:
                self._proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self._proc.kill()
        self._proc = None

    def list_segments_chronological(self) -> List[Path]:
        if not self.buffer_dir.exists():
            return []
        segs = [p for p in self.buffer_dir.glob("seg_*.ts") if p.stat().st_size > 0]
        # Sort by mtime so wrap-around segments stay in true chronological order!
        segs.sort(key=lambda p: p.stat().st_mtime)
        return segs

    def extract_recent_window(self, out_mp4: Path, window_seconds: int = 50) -> Path:
        """
        Concatenate the most recent TS segments covering `window_seconds` into a clean H.264/AAC MP4.
        """
        segs = self.list_segments_chronological()
        if not segs:
            raise FileNotFoundError(f"No segments available in ring buffer {self.buffer_dir}")

        needed = max(1, (window_seconds + self.segment_seconds - 1) // self.segment_seconds)
        chosen = segs[-needed:]

        out_mp4 = Path(out_mp4)
        out_mp4.parent.mkdir(parents=True, exist_ok=True)
        concat_list = self.buffer_dir / f"concat_{int(time.time() * 1000)}.txt"
        concat_list.write_text(
            "\n".join(f"file '{str(p.resolve())}'" for p in chosen) + "\n",
            encoding="utf-8",
        )

        ffmpeg_bin, _ = resolve_ffmpeg_binaries()
        try:
            subprocess.run(
                [
                    ffmpeg_bin,
                    "-y",
                    "-f", "concat",
                    "-safe", "0",
                    "-i", str(concat_list),
                    "-t", str(window_seconds),
                    "-c:v", "libx264",
                    "-preset", "veryfast",
                    "-pix_fmt", "yuv420p",
                    "-c:a", "aac",
                    "-b:a", "128k",
                    "-movflags", "+faststart",
                    str(out_mp4),
                ],
                capture_output=True,
                check=True,
            )
        finally:
            concat_list.unlink(missing_ok=True)

        return out_mp4

    def seed_from_video_file(self, source_video: Path) -> List[Path]:
        """
        Split a local MP4 into rolling TS segments (useful for tests & offline simulation).
        """
        if self.buffer_dir.exists():
            shutil.rmtree(self.buffer_dir, ignore_errors=True)
        self.buffer_dir.mkdir(parents=True, exist_ok=True)
        ffmpeg_bin, _ = resolve_ffmpeg_binaries()
        seg_pattern = str(self.buffer_dir / "seg_%03d.ts")
        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i", str(source_video),
                "-c:v", "libx264",
                "-preset", "ultrafast",
                "-g", str(max(30, self.segment_seconds * 30)),
                "-keyint_min", str(max(30, self.segment_seconds * 30)),
                "-sc_threshold", "0",
                "-c:a", "aac",
                "-f", "segment",
                "-segment_time", str(self.segment_seconds),
                "-reset_timestamps", "1",
                seg_pattern,
            ],
            capture_output=True,
            check=True,
        )
        return self.list_segments_chronological()
