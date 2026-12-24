from __future__ import annotations

import hashlib
import math
import re
from dataclasses import dataclass
from typing import Dict, List, Optional, Sequence, Set

from .asr import WordTimestamp
from .audio_hype import AudioHypeProfile, PauseSpan


CATEGORY_LEXICON: Dict[str, List[str]] = {
    "shock": ["wait", "what", "no", "way", "wtf", "shocked", "serious", "hold", "stop", "bro", "omg", "unreal"],
    "fail": ["fail", "died", "lost", "rip", "wasted", "cooked", "sold", "choked", "disaster", "oof", "bruh"],
    "roast": ["emotional", "damage", "roast", "ratio", "cooked", "destroyed", "savage", "burned", "brutal"],
    "cap": ["cap", "lying", "lie", "fake", "scam", "fraud", "sus", "doubt", "bs", "really"],
    "awkward": ["awkward", "cricket", "silence", "pause", "uh", "um", "weird", "cringe", "quiet"],
    "hype": ["clip", "insane", "clutch", "win", "goat", "lets", "go", "fire", "crazy", "w", "massive"],
}

EMBED_DIM = 64


def embed_meme_intent(text: str) -> List[float]:
    """
    Deterministic 64-dim semantic intent embedding combining category lexicon projections
    and hashed token n-grams (L2-normalized for cosine similarity & pgvector compatibility).
    """
    vec = [0.0] * EMBED_DIM
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    categories = list(CATEGORY_LEXICON.keys())

    # First 12 dimensions encode strong category signals
    for cat_idx, cat in enumerate(categories):
        lex = CATEGORY_LEXICON[cat]
        hits = sum(1 for t in tokens if t in lex or t == cat)
        if hits:
            vec[cat_idx * 2] += 2.2 * hits
            vec[cat_idx * 2 + 1] += 1.4 * math.sqrt(hits)

    # Remaining 52 dimensions encode hashed lexical features
    for tok in tokens:
        h = int(hashlib.sha256(tok.encode("utf-8")).hexdigest()[:8], 16)
        slot = 12 + (h % (EMBED_DIM - 12))
        sign = 1.0 if (h & 1) == 0 else -1.0
        vec[slot] += sign * 0.65

    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 5) for v in vec]


def cosine_similarity(a: Sequence[float], b: Sequence[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


@dataclass
class MemeAssetRecord:
    id: str
    slug: str
    title: str
    category: str
    insert_mode: str  # cutaway_full | greenscreen_chroma | pip_overlay
    chroma_key_hex: Optional[str]
    duration_ms: int
    video_r2_key: str
    tags: List[str]
    intent_embedding: List[float]


@dataclass
class PlannedMemeInsert:
    meme_asset_id: str
    meme_title: str
    meme_video_r2_key: str
    trigger_ms: int  # offset from clip start
    duration_ms: int
    insert_mode: str  # cutaway_full | greenscreen_chroma | pip_overlay
    chroma_key_hex: Optional[str]
    audio_mix_mode: str  # duck_original | mute_original | layer_sfx
    position_box: Optional[Dict[str, float]]
    ai_rationale: str


def _classify_beat_intent(context_text: str, audio_peak: float) -> tuple[str, str]:
    tokens = set(re.findall(r"[a-z0-9]+", context_text.lower()))
    best_cat = "shock" if audio_peak >= 0.72 else "hype"
    best_hits = 0
    for cat, lex in CATEGORY_LEXICON.items():
        hits = len(tokens.intersection(lex))
        if hits > best_hits:
            best_hits = hits
            best_cat = cat
    query = f"{best_cat} {context_text}".strip()
    return best_cat, query


def plan_meme_inserts(
    clip_words: List[WordTimestamp],
    clip_pauses: List[PauseSpan],
    clip_audio_hype: List[float],
    clip_duration_ms: int,
    meme_assets: List[MemeAssetRecord],
    intensity: str = "viral",
    used_meme_ids: Optional[Set[str]] = None,
) -> List[PlannedMemeInsert]:
    """
    AI Meme Director:
    1. Respects intensity ('off' -> 0, 'subtle' -> max 1, 'viral' -> up to 2-3).
    2. Protects opening hook (>= 2500ms) and enforces minimum spacing (>= 7500ms).
    3. Finds exact comedic/reaction beats using word cues, audio hype spikes, and clean pauses.
    4. Matches the best meme video via semantic vector cosine similarity with cooldown penalties.
    """
    if intensity == "off" or not meme_assets or clip_duration_ms < 5500:
        return []

    max_inserts = 1 if intensity == "subtle" else min(3, max(1, clip_duration_ms // 12000))
    min_spacing_ms = 8000 if clip_duration_ms >= 18000 else 5500
    used = set(used_meme_ids or set())

    # Step 1: Collect candidate beat timestamps inside [2500ms, clip_duration_ms - 1800ms]
    safe_start = 2500
    safe_end = max(safe_start + 500, clip_duration_ms - 1800)

    candidates: List[tuple[float, int, bool, str]] = []  # (score, trigger_ms, is_pause, reason)

    # 1a. Strong audio hype peaks (right after peak ends -> punchline reaction!)
    for sec, val in enumerate(clip_audio_hype):
        t_ms = sec * 1000 + 700
        if safe_start <= t_ms <= safe_end and val >= 0.62:
            # Prefer snapping to a nearby pause within 900ms if one exists
            near_pause = next(
                (p for p in clip_pauses if abs(p.start_ms - t_ms) <= 900 and p.duration_ms >= 180),
                None,
            )
            trigger = near_pause.start_ms + 40 if near_pause else t_ms
            candidates.append((val + (0.25 if near_pause else 0.0), trigger, near_pause is not None, "Audio hype spike reaction beat"))

    # 1b. Sentence/exclamation punchline pauses
    for w in clip_words:
        if safe_start <= w.end_ms <= safe_end and any(ch in w.text for ch in ("!", "?")):
            candidates.append((0.86, w.end_ms + 60, True, f"Punchline beat after '{w.text}'"))

    # 1c. Clean speech pauses (classic awkward/cutaway beat)
    for p in clip_pauses:
        if safe_start <= p.start_ms <= safe_end and p.duration_ms >= 260:
            candidates.append((0.72, p.start_ms + 50, True, "Clean speech pause ideal for meme cutaway"))

    # Fallback beat near 40% of clip if audio/words were flat
    if not candidates and safe_end > safe_start:
        mid = int(clip_duration_ms * 0.42)
        candidates.append((0.65, max(safe_start, min(safe_end, mid)), True, "Mid-clip retention pattern interrupt"))

    candidates.sort(key=lambda c: c[0], reverse=True)

    planned: List[PlannedMemeInsert] = []
    for beat_score, trigger_ms, is_pause, beat_reason in candidates:
        if len(planned) >= max_inserts:
            break
        if any(abs(trigger_ms - p.trigger_ms) < min_spacing_ms for p in planned):
            continue

        # Gather surrounding 4s of transcript words for semantic intent classification
        ctx_words = [
            w.text for w in clip_words if (trigger_ms - 3500) <= w.start_ms <= (trigger_ms + 800)
        ]
        ctx_text = " ".join(ctx_words)
        sec_idx = min(len(clip_audio_hype) - 1, max(0, trigger_ms // 1000)) if clip_audio_hype else 0
        audio_peak = clip_audio_hype[sec_idx] if clip_audio_hype else 0.7

        category, query = _classify_beat_intent(ctx_text, audio_peak)
        q_vec = embed_meme_intent(query)

        # Rank meme assets by semantic cosine similarity + mode match + cooldown penalty
        best_asset: Optional[MemeAssetRecord] = None
        best_sim = -999.0
        for asset in meme_assets:
            a_vec = asset.intent_embedding or embed_meme_intent(f"{asset.category} {asset.title} {' '.join(asset.tags)}")
            sim = cosine_similarity(q_vec, a_vec)
            if asset.category == category:
                sim += 0.22
            if is_pause and asset.insert_mode == "cutaway_full":
                sim += 0.12
            if not is_pause and asset.insert_mode in ("greenscreen_chroma", "pip_overlay"):
                sim += 0.14
            if asset.id in used:
                sim -= 0.45  # Cooldown penalty prevents repeating same meme back-to-back
            if sim > best_sim:
                best_sim = sim
                best_asset = asset

        if not best_asset:
            continue

        used.add(best_asset.id)
        if used_meme_ids is not None:
            used_meme_ids.add(best_asset.id)

        insert_mode = best_asset.insert_mode
        pos_box = None
        audio_mix = "mute_original" if insert_mode == "cutaway_full" else "duck_original"
        if insert_mode == "pip_overlay":
            pos_box = {"x": 0.56, "y": 0.08, "w": 0.38, "h": 0.24}
        elif insert_mode == "greenscreen_chroma":
            pos_box = {"x": 0.22, "y": 0.46, "w": 0.56, "h": 0.34}

        planned.append(
            PlannedMemeInsert(
                meme_asset_id=best_asset.id,
                meme_title=best_asset.title,
                meme_video_r2_key=best_asset.video_r2_key,
                trigger_ms=int(trigger_ms),
                duration_ms=min(3200, max(900, best_asset.duration_ms)),
                insert_mode=insert_mode,
                chroma_key_hex=best_asset.chroma_key_hex,
                audio_mix_mode=audio_mix,
                position_box=pos_box,
                ai_rationale=f"{beat_reason} → matched '{best_asset.title}' ({category}, {insert_mode}).",
            )
        )

    planned.sort(key=lambda p: p.trigger_ms)
    return planned
