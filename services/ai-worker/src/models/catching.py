from __future__ import annotations

import json
import re
from dataclasses import dataclass
from typing import Dict, List, Optional

import httpx

from ..config import WorkerConfig
from .asr import WordTimestamp
from .audio_hype import AudioHypeProfile, PauseSpan
from .vision import VisualSalienceProfile


@dataclass
class CatchingClipCandidate:
    title: str
    hook_summary: str
    start_ms: int
    end_ms: int
    catch_score: int  # 0..100
    score_breakdown: Dict[str, object]


HOOK_KEYWORDS = {
    "wait", "bro", "chat", "clip", "no", "way", "insane", "crazy", "never",
    "watch", "stop", "serious", "what", "how", "secret", "mistake", "failed",
    "exposed", "omg", "god", "clutch", "wtf", "cooked", "fraud", "scam",
}


def snap_to_pause(target_ms: int, pauses: List[PauseSpan], max_delta_ms: int = 1200) -> int:
    best_ms = target_ms
    best_dist = max_delta_ms + 1
    for p in pauses:
        mid = (p.start_ms + p.end_ms) // 2
        dist = abs(mid - target_ms)
        if dist < best_dist:
            best_dist = dist
            best_ms = mid
    return best_ms


def _score_narrative_window(words: List[WordTimestamp], start_ms: int, end_ms: int) -> tuple[float, str]:
    win_words = [w for w in words if w.start_ms >= start_ms and w.end_ms <= end_ms]
    if not win_words:
        return 0.45, "High energy visual/audio moment"

    tokens = [re.sub(r"[^a-z0-9]", "", w.text.lower()) for w in win_words]
    hook_hits = sum(1 for t in tokens[:10] if t in HOOK_KEYWORDS)
    total_hits = sum(1 for t in tokens if t in HOOK_KEYWORDS)
    exclamations = sum(1 for w in win_words if "!" in w.text or "?" in w.text)

    # Strong 0-3s hook bonus
    opening_words = [w for w in win_words if w.start_ms <= start_ms + 3000]
    opening_density = min(1.0, len(opening_words) / 6.0)

    score = min(
        1.0,
        0.35 + 0.14 * min(3, hook_hits) + 0.05 * min(5, total_hits) + 0.08 * min(3, exclamations) + 0.15 * opening_density,
    )
    excerpt = " ".join(w.text for w in win_words[:10])
    return score, excerpt


def _try_gemini_moment_selection(
    words: List[WordTimestamp],
    audio_hype: AudioHypeProfile,
    visual: VisualSalienceProfile,
    duration_ms: int,
    target_count: int,
    min_clip_s: int,
    max_clip_s: int,
    topic_prompt: Optional[str],
    config: WorkerConfig,
) -> Optional[List[CatchingClipCandidate]]:
    if not config.gemini_api_key or config.llm_provider == "heuristic":
        return None

    # Build compact timestamped transcript + hype spike summary for Gemini 2.5 Flash
    transcript_lines = []
    bucket_start = None
    bucket_words: List[str] = []
    for w in words:
        if bucket_start is None:
            bucket_start = w.start_ms
        bucket_words.append(w.text)
        if w.end_ms - bucket_start >= 4000 or w.text.endswith((".", "!", "?")):
            transcript_lines.append(f"[{bucket_start}ms-{w.end_ms}ms] {' '.join(bucket_words)}")
            bucket_start = None
            bucket_words = []
    if bucket_words and bucket_start is not None:
        transcript_lines.append(f"[{bucket_start}ms-{words[-1].end_ms}ms] {' '.join(bucket_words)}")

    prompt = f"""You are an elite viral short-form video editor for Kick/Twitch streams and YouTube.
Find the {target_count} MOST HIGH-CATCHING, attention-grabbing moments in this video (total duration {duration_ms}ms).
Each clip must be between {min_clip_s * 1000}ms and {max_clip_s * 1000}ms long, non-overlapping, with an immediate 0-3 second hook.
{f'User topic focus: {topic_prompt}' if topic_prompt else ''}

Audio hype spikes (loud reactions/laughter/screams) at ms: {audio_hype.spike_timestamps_ms[:25]}
Hard visual scene cuts at ms: {visual.scene_cuts_ms[:25]}

Transcript:
{chr(10).join(transcript_lines[:250])}

Return ONLY valid JSON with key "clips": an array of objects:
{{
  "clips": [
    {{
      "title": "Punchy viral title (max 65 chars)",
      "hook_summary": "Why the first 3 seconds grab attention",
      "start_ms": 1200,
      "end_ms": 22500,
      "hook_narrative": 92,
      "rationale": "Short explanation of why this area is high-catching"
    }}
  ]
}}"""

    url = f"https://generativelanguage.googleapis.com/v1beta/models/{config.gemini_model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.35},
    }
    try:
        resp = httpx.post(url, params={"key": config.gemini_api_key}, json=payload, timeout=60.0)
        resp.raise_for_status()
        text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        raw_clips = parsed.get("clips", [])
        candidates: List[CatchingClipCandidate] = []
        for item in raw_clips[:target_count]:
            s_ms = max(0, min(duration_ms - 4000, int(item["start_ms"])))
            e_ms = max(s_ms + 4000, min(duration_ms, int(item["end_ms"])))
            # Enforce user-requested clip duration window (capped at max_clip_s, up to 180s)
            max_dur_ms = max_clip_s * 1000
            min_dur_ms = min(min_clip_s * 1000, max_dur_ms)
            if e_ms - s_ms > max_dur_ms:
                e_ms = min(duration_ms, s_ms + max_dur_ms)
            elif e_ms - s_ms < min_dur_ms:
                e_ms = min(duration_ms, s_ms + min_dur_ms)
                if e_ms - s_ms < min_dur_ms:
                    s_ms = max(0, e_ms - min_dur_ms)
            s_sec, e_sec = s_ms // 1000, max(s_ms // 1000 + 1, e_ms // 1000)
            audio_avg = (
                sum(audio_hype.per_second_hype[s_sec:e_sec]) / max(1, e_sec - s_sec)
                if audio_hype.per_second_hype
                else 0.6
            )
            vis_avg = (
                sum(visual.per_second_action[s_sec:e_sec]) / max(1, e_sec - s_sec)
                if visual.per_second_action
                else 0.6
            )
            hook_score = int(max(40, min(100, int(item.get("hook_narrative", 85)))))
            audio_score = int(round(audio_avg * 100))
            vis_score = int(round(vis_avg * 100))
            chat_score = min(100, int(round(0.6 * audio_score + 0.4 * hook_score)))
            catch = int(round(0.40 * hook_score + 0.30 * audio_score + 0.20 * vis_score + 0.10 * chat_score))
            candidates.append(
                CatchingClipCandidate(
                    title=str(item.get("title", "Viral Stream Moment"))[:120],
                    hook_summary=str(item.get("hook_summary", "High-energy opening hook"))[:220],
                    start_ms=snap_to_pause(s_ms, audio_hype.pauses, 800),
                    end_ms=min(duration_ms, snap_to_pause(e_ms, audio_hype.pauses, 800)),
                    catch_score=max(50, min(99, catch)),
                    score_breakdown={
                        "hookNarrative": hook_score,
                        "audioHype": audio_score,
                        "visualAction": vis_score,
                        "chatVelocity": chat_score,
                        "rationale": str(item.get("rationale", "Selected by Gemini multimodal hook engine")),
                    },
                )
            )
        return candidates or None
    except Exception:
        return None


def find_high_catching_moments(
    words: List[WordTimestamp],
    audio_hype: AudioHypeProfile,
    visual: VisualSalienceProfile,
    duration_ms: int,
    config: WorkerConfig,
    target_count: int = 3,
    min_clip_s: int = 12,
    max_clip_s: int = 55,
    topic_prompt: Optional[str] = None,
    chat_spikes_ms: Optional[List[int]] = None,
) -> List[CatchingClipCandidate]:
    """
    Multi-signal High-Catching Moment detector:
    Tries Gemini 2.5 Flash multimodal selection first when configured, and always
    computes deterministic Audio Hype + Visual Action + Chat Velocity + Narrative fusion.
    """
    # Clamp min/max clip durations to [5s, 180s] (3 min max) and actual video length
    total_sec = max(1, duration_ms // 1000)
    req_min_s = max(5, min(180, int(min_clip_s)))
    req_max_s = max(req_min_s, min(180, int(max_clip_s)))
    eff_max_s = min(req_max_s, total_sec)
    eff_min_s = min(req_min_s, eff_max_s)

    llm_picks = _try_gemini_moment_selection(
        words=words,
        audio_hype=audio_hype,
        visual=visual,
        duration_ms=duration_ms,
        target_count=target_count,
        min_clip_s=eff_min_s,
        max_clip_s=eff_max_s,
        topic_prompt=topic_prompt,
        config=config,
    )
    if llm_picks:
        return sorted(llm_picks, key=lambda c: c.catch_score, reverse=True)

    # Multi-signal sliding window fusion (works 100% locally with zero API keys)
    chat_set = set(s // 1000 for s in (chat_spikes_ms or []))
    # Pick a natural target window inside the user's [eff_min_s, eff_max_s] range (supports up to 180s / 3 mins!)
    if eff_max_s == eff_min_s:
        win_s = eff_max_s
    elif total_sec <= eff_max_s:
        win_s = min(eff_max_s, max(eff_min_s, total_sec // max(1, target_count)))
    else:
        win_s = (eff_min_s + eff_max_s) // 2
    win_s = max(4, min(total_sec, max(eff_min_s, min(eff_max_s, win_s))))
    stride_s = max(2, min(15, win_s // 3))

    scored_windows = []
    for start_s in range(0, max(1, total_sec - win_s + 1), stride_s):
        end_s = min(total_sec, start_s + win_s)
        s_ms, e_ms = start_s * 1000, end_s * 1000

        audio_slice = audio_hype.per_second_hype[start_s:end_s] or [0.5]
        vis_slice = visual.per_second_action[start_s:end_s] or [0.5]
        # Peak + average captures sudden screams/explosions better than flat mean
        audio_val = 0.55 * max(audio_slice) + 0.45 * (sum(audio_slice) / len(audio_slice))
        vis_val = 0.50 * max(vis_slice) + 0.50 * (sum(vis_slice) / len(vis_slice))
        narrative_val, excerpt = _score_narrative_window(words, s_ms, e_ms)

        chat_hits = sum(1 for sec in range(start_s, end_s) if sec in chat_set)
        chat_val = min(1.0, 0.35 + 0.3 * chat_hits) if chat_set else min(1.0, 0.7 * audio_val + 0.3 * vis_val)

        # Boost windows that contain an audio hype spike in the opening 5 seconds
        opening_spike = any(s_ms <= sp <= s_ms + 5000 for sp in audio_hype.spike_timestamps_ms)
        if opening_spike:
            narrative_val = min(1.0, narrative_val + 0.14)

        catch = int(round((0.35 * narrative_val + 0.35 * audio_val + 0.20 * vis_val + 0.10 * chat_val) * 100))
        scored_windows.append(
            (
                catch,
                s_ms,
                e_ms,
                int(round(narrative_val * 100)),
                int(round(audio_val * 100)),
                int(round(vis_val * 100)),
                int(round(chat_val * 100)),
                excerpt,
                opening_spike,
            )
        )

    scored_windows.sort(key=lambda x: x[0], reverse=True)

    selected: List[CatchingClipCandidate] = []
    for row in scored_windows:
        catch, s_ms, e_ms, hook_s, audio_s, vis_s, chat_s, excerpt, opening_spike = row
        # Enforce non-overlap
        if any(not (e_ms <= c.start_ms + 1500 or s_ms >= c.end_ms - 1500) for c in selected):
            continue

        snapped_s = max(0, snap_to_pause(s_ms, audio_hype.pauses, 900))
        snapped_e = min(duration_ms, snap_to_pause(e_ms, audio_hype.pauses, 900))
        if snapped_e - snapped_s < 4000:
            snapped_s, snapped_e = s_ms, e_ms
        # Never exceed the user's max clip duration (hard max 3 mins / 180s)
        if snapped_e - snapped_s > eff_max_s * 1000:
            snapped_e = min(duration_ms, snapped_s + eff_max_s * 1000)

        idx = len(selected) + 1
        reasons = []
        if opening_spike:
            reasons.append("immediate audio hype hook")
        if audio_s >= 70:
            reasons.append("high vocal/reaction energy")
        if vis_s >= 65:
            reasons.append("strong on-screen motion")
        if not reasons:
            reasons.append("strong conversational retention arc")

        short_hook = excerpt[:60].strip() if excerpt else f"High-Catching Moment #{idx}"
        title = short_hook if len(short_hook) >= 12 else f"High-Catching Stream Moment #{idx}"

        selected.append(
            CatchingClipCandidate(
                title=title,
                hook_summary=f"Opens strong ({snapped_s / 1000:.1f}s–{snapped_e / 1000:.1f}s) with {', '.join(reasons)}.",
                start_ms=snapped_s,
                end_ms=snapped_e,
                catch_score=max(52, min(99, catch)),
                score_breakdown={
                    "hookNarrative": hook_s,
                    "audioHype": audio_s,
                    "visualAction": vis_s,
                    "chatVelocity": chat_s,
                    "rationale": f"Caught via {', '.join(reasons)}.",
                },
            )
        )
        if len(selected) >= target_count:
            break

    # Guarantee at least one clip even for very short videos
    if not selected and duration_ms >= 2000:
        selected.append(
            CatchingClipCandidate(
                title="Full Stream Highlight",
                hook_summary="Top highlight extracted from short source video.",
                start_ms=0,
                end_ms=duration_ms,
                catch_score=82,
                score_breakdown={
                    "hookNarrative": 80,
                    "audioHype": 82,
                    "visualAction": 80,
                    "chatVelocity": 78,
                    "rationale": "Short video auto-framed as single high-catching clip.",
                },
            )
        )

    return selected
