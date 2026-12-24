from pathlib import Path

from src.models.asr import WordTimestamp
from src.models.meme_director import PlannedMemeInsert
from src.pipeline.captions import generate_ass_subtitles, shift_words_for_cutaways


def test_cutaway_shifts_following_words():
    words = [
        WordTimestamp(text="WAIT", start_ms=500, end_ms=900),
        WordTimestamp(text="BRO", start_ms=1000, end_ms=1400),
        WordTimestamp(text="NO", start_ms=4200, end_ms=4600),
        WordTimestamp(text="WAY!", start_ms=4700, end_ms=5100),
    ]
    memes = [
        PlannedMemeInsert(
            meme_asset_id="m1",
            meme_title="WAIT A MINUTE",
            meme_video_r2_key="memes/m1.mp4",
            trigger_ms=3000,
            duration_ms=1800,
            insert_mode="cutaway_full",
            chroma_key_hex=None,
            audio_mix_mode="mute_original",
            position_box=None,
            ai_rationale="Cutaway beat",
        ),
        PlannedMemeInsert(
            meme_asset_id="m2",
            meme_title="WASTED",
            meme_video_r2_key="memes/m2.mp4",
            trigger_ms=4500,
            duration_ms=1500,
            insert_mode="greenscreen_chroma",  # Overlay must NOT shift subtitles!
            chroma_key_hex="00FF00",
            audio_mix_mode="duck_original",
            position_box={"x": 0.2, "y": 0.5, "w": 0.5, "h": 0.3},
            ai_rationale="Overlay beat",
        ),
    ]

    shifted = shift_words_for_cutaways(words, memes)
    assert shifted[0].start_ms == 500
    assert shifted[1].start_ms == 1000
    # Words after trigger_ms=3000 shift by +1800ms (only from cutaway_full, not greenscreen_chroma)
    assert shifted[2].start_ms == 6000
    assert shifted[3].start_ms == 6500


def test_generate_ass_subtitles(tmp_path: Path):
    words = [
        WordTimestamp(text="Clip", start_ms=200, end_ms=500),
        WordTimestamp(text="that", start_ms=550, end_ms=850),
        WordTimestamp(text="chat!", start_ms=900, end_ms=1300),
    ]
    ass_file = generate_ass_subtitles(words, [], "streamer_neon", tmp_path / "out.ass")
    text = ass_file.read_text("utf-8")
    assert "PlayResX: 1080" in text
    assert "PlayResY: 1920" in text
    assert "CLIP" in text
    assert "Dialogue:" in text
