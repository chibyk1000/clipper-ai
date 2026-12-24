from src.config import load_config
from src.models.asr import WordTimestamp
from src.models.audio_hype import AudioHypeProfile, PauseSpan
from src.models.catching import find_high_catching_moments
from src.models.vision import VisualSalienceProfile


def test_find_high_catching_moments_prioritizes_hype_spikes():
    config = load_config()
    # 40-second simulated stream with a big hype + visual spike around 18-26s
    audio = [0.2] * 40
    visual = [0.2] * 40
    for s in range(18, 27):
        audio[s] = 0.92
        visual[s] = 0.88

    words = [
        WordTimestamp(text="BRO", start_ms=18200, end_ms=18500),
        WordTimestamp(text="CLIP", start_ms=18600, end_ms=18900),
        WordTimestamp(text="THAT!", start_ms=19000, end_ms=19400),
        WordTimestamp(text="INSANE!", start_ms=20000, end_ms=20600),
    ]
    hype_profile = AudioHypeProfile(
        duration_ms=40000,
        per_second_hype=audio,
        spike_timestamps_ms=[19500],
        pauses=[PauseSpan(17500, 18000), PauseSpan(28000, 28500)],
    )
    vis_profile = VisualSalienceProfile(per_second_action=visual, scene_cuts_ms=[18000])

    picks = find_high_catching_moments(
        words=words,
        audio_hype=hype_profile,
        visual=vis_profile,
        duration_ms=40000,
        config=config,
        target_count=2,
        min_clip_s=10,
        max_clip_s=15,
    )
    assert len(picks) >= 1
    top = picks[0]
    assert top.catch_score >= 70
    # Top clip must overlap the 18-27s hype spike!
    assert top.start_ms <= 22000 and top.end_ms >= 20000


def test_find_high_catching_moments_honors_up_to_3min_clip_length():
    config = load_config()
    # 10-minute (600s) stream
    audio = [0.3] * 600
    visual = [0.3] * 600
    for s in range(180, 260):
        audio[s] = 0.9
        visual[s] = 0.85

    hype_profile = AudioHypeProfile(
        duration_ms=600_000,
        per_second_hype=audio,
        spike_timestamps_ms=[190_000],
        pauses=[],
    )
    vis_profile = VisualSalienceProfile(per_second_action=visual, scene_cuts_ms=[180_000])

    picks = find_high_catching_moments(
        words=[],
        audio_hype=hype_profile,
        visual=vis_profile,
        duration_ms=600_000,
        config=config,
        target_count=2,
        min_clip_s=120,
        max_clip_s=180,
    )
    assert len(picks) == 2
    for c in picks:
        dur_s = (c.end_ms - c.start_ms) / 1000.0
        assert 120 <= dur_s <= 180

    # Values above 180s must be hard-capped at 180s (3 minutes)
    capped = find_high_catching_moments(
        words=[],
        audio_hype=hype_profile,
        visual=vis_profile,
        duration_ms=600_000,
        config=config,
        target_count=1,
        min_clip_s=150,
        max_clip_s=300,
    )
    assert len(capped) == 1
    assert (capped[0].end_ms - capped[0].start_ms) <= 180_000
