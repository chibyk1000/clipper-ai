from pathlib import Path

from src.ffmpeg_utils import generate_synthetic_stream_video, probe_video
from src.models.asr import WordTimestamp
from src.pipeline.render import render_vertical_clip_with_memes


def test_free_tier_720p_and_dynamic_keyframes_render(tmp_path: Path):
    src = generate_synthetic_stream_video(tmp_path / "src.mp4", duration_sec=8)
    words = [
        WordTimestamp(text="EDITED", start_ms=400, end_ms=900),
        WordTimestamp(text="CAPTION", start_ms=950, end_ms=1500),
        WordTimestamp(text="SYNC!", start_ms=1550, end_ms=2100),
    ]
    keyframes = [
        {"tMs": 0, "cx": 0.35},
        {"tMs": 2000, "cx": 0.65},
        {"tMs": 4500, "cx": 0.45},
    ]

    out = render_vertical_clip_with_memes(
        source_video=src,
        start_ms=0,
        end_ms=5000,
        layout_mode="single_track",
        facecam_box=None,
        crop_keyframes=keyframes,
        clip_words=words,
        caption_preset_id="hormozi_pop",
        meme_inserts=[],
        meme_local_files={},
        out_video_path=tmp_path / "free_720p.mp4",
        out_thumb_path=tmp_path / "free_720p.jpg",
        work_dir=tmp_path / "work",
        watermark_text="Clipper AI",
        target_resolution="720p",
    )

    meta = probe_video(out.video_path)
    assert meta.width == 720
    assert meta.height == 1280
    assert meta.has_audio is True
