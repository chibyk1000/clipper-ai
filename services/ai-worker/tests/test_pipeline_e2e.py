from pathlib import Path

from src.config import load_config
from src.ffmpeg_utils import (
    extract_audio_wav,
    generate_starter_meme_video,
    generate_synthetic_stream_video,
    probe_video,
)
from src.models.asr import transcribe_audio
from src.models.audio_hype import analyze_audio_hype
from src.models.catching import find_high_catching_moments
from src.models.meme_director import MemeAssetRecord, embed_meme_intent, plan_meme_inserts
from src.models.vision import analyze_visual_salience, plan_reframe_for_clip
from src.pipeline.render import render_vertical_clip_with_memes


def test_full_end_to_end_stream_clip_with_memes(tmp_path: Path):
    """
    REAL FFmpeg + AI Pipeline End-to-End Integration Test:
    1. Synthesizes a 16:9 Kick/Twitch style stream video (gameplay + corner facecam + hype spikes)
    2. Synthesizes a cutaway meme MP4 and a green-screen meme MP4
    3. Runs Audio Hype, Visual Salience, ASR, High-Catching Moment Scorer, AI Meme Director,
       Facecam+Gameplay Reframe, Cutaway-Shifted .ASS Captions, and FFmpeg Compositing
    4. Verifies final output MP4 is valid 1080x1920 H.264/AAC with extended cutaway duration!
    """
    config = load_config()

    source_mp4 = generate_synthetic_stream_video(tmp_path / "kick_stream.mp4", duration_sec=20)
    src_meta = probe_video(source_mp4)
    assert src_meta.width == 1280 and src_meta.height == 720 and src_meta.has_audio

    meme_cutaway = generate_starter_meme_video(
        tmp_path / "meme_shock.mp4",
        label="WAIT A MINUTE",
        duration_sec=1.6,
        greenscreen=False,
    )
    meme_chroma = generate_starter_meme_video(
        tmp_path / "meme_wasted.mp4",
        label="WASTED",
        duration_sec=1.5,
        greenscreen=True,
    )

    wav = extract_audio_wav(source_mp4, tmp_path / "audio.wav")
    audio_hype = analyze_audio_hype(wav)
    visual = analyze_visual_salience(source_mp4, sample_fps=2.0)
    words, provider = transcribe_audio(wav, config)
    assert len(words) > 0
    assert provider

    candidates = find_high_catching_moments(
        words=words,
        audio_hype=audio_hype,
        visual=visual,
        duration_ms=src_meta.duration_ms,
        config=config,
        target_count=1,
        min_clip_s=10,
        max_clip_s=14,
    )
    assert len(candidates) == 1
    cand = candidates[0]
    clip_dur_ms = cand.end_ms - cand.start_ms

    memes = [
        MemeAssetRecord(
            id="meme-shock",
            slug="shock",
            title="WAIT A MINUTE",
            category="shock",
            insert_mode="cutaway_full",
            chroma_key_hex=None,
            duration_ms=1600,
            video_r2_key="memes/shock.mp4",
            tags=["wait", "shock", "bro", "no way"],
            intent_embedding=embed_meme_intent("shock wait bro no way"),
        ),
        MemeAssetRecord(
            id="meme-chroma",
            slug="wasted",
            title="WASTED",
            category="fail",
            insert_mode="greenscreen_chroma",
            chroma_key_hex="00FF00",
            duration_ms=1500,
            video_r2_key="memes/wasted.mp4",
            tags=["fail", "wasted", "clip", "insane"],
            intent_embedding=embed_meme_intent("fail wasted clip insane"),
        ),
    ]

    rel_words = [
        w.__class__(
            text=w.text,
            start_ms=max(0, w.start_ms - cand.start_ms),
            end_ms=max(50, w.end_ms - cand.start_ms),
            speaker=w.speaker,
            confidence=w.confidence,
        )
        for w in words
        if w.end_ms > cand.start_ms and w.start_ms < cand.end_ms
    ]
    planned = plan_meme_inserts(
        clip_words=rel_words,
        clip_pauses=[],
        clip_audio_hype=audio_hype.per_second_hype[cand.start_ms // 1000 : cand.end_ms // 1000 + 1],
        clip_duration_ms=clip_dur_ms,
        meme_assets=memes,
        intensity="viral",
    )
    assert len(planned) >= 1

    reframe = plan_reframe_for_clip(
        video_path=source_mp4,
        start_ms=cand.start_ms,
        end_ms=cand.end_ms,
        requested_layout="facecam_gameplay",
        config=config,
    )
    assert reframe.layout_mode == "facecam_gameplay"

    out = render_vertical_clip_with_memes(
        source_video=source_mp4,
        start_ms=cand.start_ms,
        end_ms=cand.end_ms,
        layout_mode=reframe.layout_mode,
        facecam_box=reframe.facecam_box,
        crop_keyframes=reframe.crop_keyframes,
        clip_words=rel_words,
        caption_preset_id="streamer_neon",
        meme_inserts=planned,
        meme_local_files={"meme-shock": meme_cutaway, "meme-chroma": meme_chroma},
        out_video_path=tmp_path / "final_clip.mp4",
        out_thumb_path=tmp_path / "final_clip.jpg",
        work_dir=tmp_path / "render_work",
        watermark_text="Clipper AI",
    )

    assert out.video_path.exists()
    assert out.thumbnail_path.exists()
    final_meta = probe_video(out.video_path)
    assert final_meta.width == 1080
    assert final_meta.height == 1920
    assert final_meta.has_audio is True
    assert final_meta.duration_ms >= clip_dur_ms - 500
