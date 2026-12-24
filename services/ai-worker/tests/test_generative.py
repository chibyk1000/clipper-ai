from pathlib import Path

from src.config import load_config
from src.ffmpeg_utils import probe_video
from src.models.generative import generate_ai_media


def test_nano_banana_2k_image_and_seedance_480p_i2v(tmp_path: Path):
    config = load_config()
    img = generate_ai_media(
        model_id="nano-banana-pro",
        kind="image",
        prompt="Cyberpunk Kick streamer reaction thumbnail with neon green glow",
        resolution="2K",
        aspect_ratio="9:16",
        duration_seconds=5,
        work_dir=tmp_path / "img",
        config=config,
    )
    assert img.output_path.exists()
    assert img.width == 1152 and img.height == 2048

    # Image-to-Video using Seedance 2.5 at 480p from the Nano Banana 2K frame
    vid = generate_ai_media(
        model_id="seedance-2.5",
        kind="video",
        prompt="Slow cinematic zoom into shocked gamer face",
        resolution="480p",
        aspect_ratio="9:16",
        duration_seconds=3,
        work_dir=tmp_path / "vid",
        config=config,
        reference_image=img.output_path,
    )
    assert vid.output_path.exists()
    meta = probe_video(vid.output_path)
    assert meta.width == 480 and meta.height == 854
    assert meta.has_audio is True


def test_open_source_flux_schnell_and_wan22_pipeline(tmp_path: Path):
    config = load_config()
    img = generate_ai_media(
        model_id="flux-schnell",
        kind="image",
        prompt="Neon cyberpunk streaming room with green LED backdrop",
        resolution="1K",
        aspect_ratio="9:16",
        duration_seconds=5,
        work_dir=tmp_path / "flux",
        config=config,
    )
    assert img.output_path.exists()

    vid = generate_ai_media(
        model_id="wan-2.2",
        kind="video",
        prompt="Dynamic camera push through neon streaming setup",
        resolution="720p",
        aspect_ratio="9:16",
        duration_seconds=3,
        work_dir=tmp_path / "wan",
        config=config,
        reference_image=img.output_path,
    )
    assert vid.output_path.exists()
    meta = probe_video(vid.output_path)
    assert meta.width == 720 and meta.height == 1280
    assert meta.has_audio is True
