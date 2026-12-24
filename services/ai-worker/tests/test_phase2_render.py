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


def test_large_watermark_and_custom_overlay_render(tmp_path: Path):
    import subprocess
    from src.ffmpeg_utils import resolve_ffmpeg_binaries

    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    src = generate_synthetic_stream_video(tmp_path / "src_wm.mp4", duration_sec=6)
    wm_path = tmp_path / "logo.png"
    # Generate a wide 400x120 RGBA transparent watermark PNG via FFmpeg
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-f",
            "lavfi",
            "-i",
            "color=c=0x53FC18@0.9:s=400x120:d=1",
            "-frames:v",
            "1",
            str(wm_path),
        ],
        capture_output=True,
        check=True,
    )

    out = render_vertical_clip_with_memes(
        source_video=src,
        start_ms=0,
        end_ms=4000,
        layout_mode="single_track",
        facecam_box=None,
        crop_keyframes=[],
        clip_words=[WordTimestamp(text="PROMO", start_ms=300, end_ms=1100)],
        caption_preset_id="hormozi_pop",
        meme_inserts=[],
        meme_local_files={},
        out_video_path=tmp_path / "wm_1080p.mp4",
        out_thumb_path=tmp_path / "wm_1080p.jpg",
        work_dir=tmp_path / "work_wm",
        watermark_text=None,
        target_resolution="1080p",
        campaign_plan={
            "enableImageOverlay": True,
            "imagePlacement": "bottom_right_watermark",
            "imageScalePct": 75,
            "imageOpacity": 0.85,
            "imageOffsetX": 84,
            "imageOffsetY": 340,
            "imageDurationSec": 0,
            "enableHook": True,
            "hookText": "WATCH THIS",
            "enableCornerBadge": True,
            "cornerBadgeText": "@goodkernelsnacks",
            "enableCta": False,
            "customOverlays": [
                {"text": "USE CODE CLIP", "position": "center", "startSec": 1.0, "durationSec": 2.0}
            ],
        },
        campaign_image_path=wm_path,
    )

    meta = probe_video(out.video_path)
    assert meta.width == 1080
    assert meta.height == 1920
    assert meta.has_audio is True
