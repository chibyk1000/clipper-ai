from src.models.asr import WordTimestamp
from src.models.audio_hype import PauseSpan
from src.models.meme_director import (
    MemeAssetRecord,
    embed_meme_intent,
    plan_meme_inserts,
)


def _sample_memes():
    return [
        MemeAssetRecord(
            id="shock-1",
            slug="wait-a-minute",
            title="WAIT A MINUTE",
            category="shock",
            insert_mode="cutaway_full",
            chroma_key_hex=None,
            duration_ms=1700,
            video_r2_key="memes/shock.mp4",
            tags=["wait", "shock", "what", "serious"],
            intent_embedding=embed_meme_intent("shock wait what serious bro"),
        ),
        MemeAssetRecord(
            id="fail-1",
            slug="wasted-fail",
            title="WASTED",
            category="fail",
            insert_mode="greenscreen_chroma",
            chroma_key_hex="00FF00",
            duration_ms=1800,
            video_r2_key="memes/fail.mp4",
            tags=["fail", "died", "choked", "wasted"],
            intent_embedding=embed_meme_intent("fail died choked wasted lost"),
        ),
    ]


def test_meme_director_respects_intensity_and_hook_guard():
    words = [
        WordTimestamp(text="Wait", start_ms=300, end_ms=600),
        WordTimestamp(text="what?!", start_ms=3400, end_ms=3800),
        WordTimestamp(text="He", start_ms=12000, end_ms=12300),
        WordTimestamp(text="choked!", start_ms=12400, end_ms=12900),
    ]
    pauses = [PauseSpan(start_ms=3850, end_ms=4300), PauseSpan(start_ms=13000, end_ms=13400)]
    hype = [0.3, 0.3, 0.4, 0.92, 0.5, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.4, 0.88, 0.4, 0.3, 0.3, 0.2, 0.2]

    assert plan_meme_inserts(words, pauses, hype, 18000, _sample_memes(), intensity="off") == []

    subtle = plan_meme_inserts(words, pauses, hype, 18000, _sample_memes(), intensity="subtle")
    assert len(subtle) == 1
    assert subtle[0].trigger_ms >= 2500

    viral = plan_meme_inserts(words, pauses, hype, 18000, _sample_memes(), intensity="viral")
    assert 1 <= len(viral) <= 2
    for ins in viral:
        assert ins.trigger_ms >= 2500
    if len(viral) == 2:
        assert abs(viral[1].trigger_ms - viral[0].trigger_ms) >= 7500
        assert viral[0].meme_asset_id != viral[1].meme_asset_id
