import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT_DIR / "services" / "ai-worker"))

from src.ffmpeg_utils import generate_synthetic_stream_video, probe_video  # type: ignore
from stream_watcher.ring_buffer import HlsRingBuffer


def test_hls_ring_buffer_extracts_valid_mp4_window(tmp_path: Path):
    src_mp4 = generate_synthetic_stream_video(tmp_path / "live_source.mp4", duration_sec=14)
    ring = HlsRingBuffer(tmp_path / "ring_buf", segment_seconds=4, wrap_count=10)

    segs = ring.seed_from_video_file(src_mp4)
    assert len(segs) >= 3

    extracted = ring.extract_recent_window(tmp_path / "window.mp4", window_seconds=8)
    assert extracted.exists()
    meta = probe_video(extracted)
    assert meta.width == 1280
    assert meta.height == 720
    assert meta.has_audio is True
    assert 5000 <= meta.duration_ms <= 9500
