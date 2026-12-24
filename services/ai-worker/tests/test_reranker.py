from src.models.catching import CatchingClipCandidate
from src.models.reranker import (
    FeedbackSample,
    fit_workspace_reranker_weights,
    rerank_candidates_for_workspace,
)


def test_reranker_adapts_to_workspace_feedback():
    # Creator repeatedly publishes high-audio-hype / high-chat clips and discards quiet talk clips
    feedback = [
        FeedbackSample(hook_narrative=65, audio_hype=96, visual_action=70, chat_velocity=95, label_weight=2.0),
        FeedbackSample(hook_narrative=60, audio_hype=94, visual_action=68, chat_velocity=92, label_weight=2.0),
        FeedbackSample(hook_narrative=92, audio_hype=35, visual_action=40, chat_velocity=30, label_weight=-1.5),
        FeedbackSample(hook_narrative=90, audio_hype=38, visual_action=42, chat_velocity=32, label_weight=-1.5),
    ]
    w = fit_workspace_reranker_weights(feedback)
    assert abs(float(w.sum()) - 1.0) < 1e-6
    # Audio hype weight should now exceed hook narrative weight
    assert w[1] > w[0]

    calm = CatchingClipCandidate(
        title="Calm Story",
        hook_summary="Calm",
        start_ms=0,
        end_ms=10000,
        catch_score=80,
        score_breakdown={"hookNarrative": 92, "audioHype": 40, "visualAction": 50, "chatVelocity": 40, "rationale": ""},
    )
    hype = CatchingClipCandidate(
        title="Loud Kick Clutch",
        hook_summary="Loud",
        start_ms=12000,
        end_ms=22000,
        catch_score=78,
        score_breakdown={"hookNarrative": 68, "audioHype": 96, "visualAction": 80, "chatVelocity": 95, "rationale": ""},
    )

    ranked = rerank_candidates_for_workspace([calm, hype], feedback)
    assert ranked[0].title == "Loud Kick Clutch"
    assert ranked[0].score_breakdown["reranked"] is True
