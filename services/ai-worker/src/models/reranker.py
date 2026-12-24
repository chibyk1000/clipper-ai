from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Sequence

import numpy as np

from .catching import CatchingClipCandidate

DEFAULT_WEIGHTS = np.array([0.35, 0.35, 0.20, 0.10], dtype=np.float64)


@dataclass
class FeedbackSample:
    hook_narrative: float
    audio_hype: float
    visual_action: float
    chat_velocity: float
    label_weight: float  # positive (export/publish/approve) vs negative (discard)


def fit_workspace_reranker_weights(
    samples: Sequence[FeedbackSample],
    lr: float = 0.08,
    l2_prior: float = 0.25,
) -> np.ndarray:
    """
    Lightweight ridge-regularized personalization model trained on a workspace's
    clip export/publish/discard feedback loop. Adapts relative feature weights
    (hookNarrative, audioHype, visualAction, chatVelocity) while staying safely
    anchored to sensible priors when sample counts are small.
    """
    w = DEFAULT_WEIGHTS.copy()
    if len(samples) < 2:
        return w

    for sample in samples:
        x = np.array(
            [
                sample.hook_narrative / 100.0,
                sample.audio_hype / 100.0,
                sample.visual_action / 100.0,
                sample.chat_velocity / 100.0,
            ],
            dtype=np.float64,
        )
        # Push weights toward features strongly present in published/exported clips
        # and away from features dominant in discarded clips
        sign = 1.0 if sample.label_weight >= 0 else -1.0
        strength = min(2.0, abs(sample.label_weight))
        centered = x - float(np.mean(x))
        w = w + lr * strength * sign * centered - lr * l2_prior * (w - DEFAULT_WEIGHTS)
        w = np.clip(w, 0.05, 0.65)
        w = w / float(np.sum(w))

    return w


def rerank_candidates_for_workspace(
    candidates: List[CatchingClipCandidate],
    feedback_samples: Sequence[FeedbackSample],
) -> List[CatchingClipCandidate]:
    """Re-score and sort clip candidates using the workspace's learned virality weights."""
    if not candidates or len(feedback_samples) < 2:
        return candidates

    weights = fit_workspace_reranker_weights(feedback_samples)
    reranked: List[CatchingClipCandidate] = []
    for cand in candidates:
        sb = cand.score_breakdown or {}
        vec = np.array(
            [
                float(sb.get("hookNarrative", 75)),
                float(sb.get("audioHype", 75)),
                float(sb.get("visualAction", 70)),
                float(sb.get("chatVelocity", 70)),
            ],
            dtype=np.float64,
        )
        personalized_score = int(round(float(np.dot(weights, vec))))
        blended = int(round(0.65 * personalized_score + 0.35 * cand.catch_score))
        updated_sb: Dict[str, object] = dict(sb)
        updated_sb["reranked"] = True
        reranked.append(
            CatchingClipCandidate(
                title=cand.title,
                hook_summary=cand.hook_summary,
                start_ms=cand.start_ms,
                end_ms=cand.end_ms,
                catch_score=max(50, min(99, blended)),
                score_breakdown=updated_sb,
            )
        )

    reranked.sort(key=lambda c: c.catch_score, reverse=True)
    return reranked
