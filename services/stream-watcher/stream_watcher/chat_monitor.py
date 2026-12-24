from __future__ import annotations

import math
import re
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Deque, Dict, List, Optional, Tuple


HYPE_CHAT_KEYWORDS = {
    "clip": 2.4,
    "clipped": 2.4,
    "clipthat": 2.8,
    "w": 1.4,
    "www": 1.8,
    "wwww": 2.0,
    "lmao": 1.7,
    "lmaooo": 2.1,
    "lmfao": 1.9,
    "wtf": 2.0,
    "noway": 2.3,
    "insane": 1.9,
    "cooked": 1.8,
    "sold": 1.6,
    "choked": 1.7,
    "clutch": 2.0,
    "goat": 1.6,
    "omg": 1.8,
    "bruh": 1.4,
    "cap": 1.6,
    "ratio": 1.5,
    "kekw": 1.8,
    "pog": 1.9,
    "pogu": 1.9,
    "omegakek": 2.0,
    "💀": 1.6,
    "😭": 1.5,
    "🔥": 1.5,
}


@dataclass
class ChatMessage:
    timestamp_s: float
    username: str
    text: str


@dataclass
class ChatSpikeEvent:
    timestamp_s: float
    zscore: float
    weighted_rate_per_sec: float
    baseline_mean: float
    top_keywords: List[str]
    sample_messages: List[str]
    trigger_reason: str


def score_message_hype_weight(text: str) -> Tuple[float, List[str]]:
    """
    Score a single live chat message: normal message = 1.0,
    messages containing clip/hype cues or ALL CAPS excitement score higher.
    """
    raw = text.strip()
    if not raw:
        return 0.0, []

    lower = raw.lower()
    collapsed = re.sub(r"\s+", "", lower)
    tokens = re.findall(r"[a-z0-9]+", lower)

    weight = 1.0
    matched: List[str] = []

    if "clip that" in lower or "clip it" in lower:
        weight += 2.6
        matched.append("clip that")
    if "no way" in lower:
        weight += 2.2
        matched.append("no way")

    for tok in tokens:
        # Normalize elongated hype words ("lmaoooooo" -> "lmaooo", "wwwwww" -> "wwww")
        norm = re.sub(r"(.)\1{3,}", r"\1\1\1", tok)
        if tok in HYPE_CHAT_KEYWORDS:
            weight += HYPE_CHAT_KEYWORDS[tok]
            matched.append(tok)
        elif norm in HYPE_CHAT_KEYWORDS:
            weight += HYPE_CHAT_KEYWORDS[norm]
            matched.append(norm)

    for emoji in ("💀", "😭", "🔥"):
        if emoji in raw:
            weight += HYPE_CHAT_KEYWORDS[emoji]
            matched.append(emoji)

    # ALL-CAPS reaction boost (e.g. "NOOOOOOO WAYYY")
    alpha = [c for c in raw if c.isalpha()]
    if len(alpha) >= 5 and sum(1 for c in alpha if c.isupper()) / len(alpha) >= 0.85:
        weight += 0.65

    if collapsed in ("w", "ww", "www", "l", "ll", "lll"):
        weight += 1.0

    return round(weight, 3), matched[:4]


class ChatVelocityMonitor:
    """
    Real-time sliding-window chat velocity & hype spike detector for Kick / Twitch / YouTube Live.
    Maintains 1-second weighted message buckets over a rolling baseline window (default 120s)
    and fires a ChatSpikeEvent when the recent 5-second burst exceeds `zscore_threshold`
    with cooldown debouncing so one moment triggers a single clean auto-clip.
    """

    def __init__(
        self,
        zscore_threshold: float = 3.0,
        baseline_window_s: int = 120,
        burst_window_s: int = 5,
        cooldown_s: float = 45.0,
        min_burst_messages: int = 6,
    ) -> None:
        self.zscore_threshold = zscore_threshold
        self.baseline_window_s = baseline_window_s
        self.burst_window_s = burst_window_s
        self.cooldown_s = cooldown_s
        self.min_burst_messages = min_burst_messages

        self._buckets: Dict[int, float] = {}
        self._recent_messages: Deque[Tuple[float, str, List[str]]] = deque(maxlen=200)
        self._last_trigger_s: float = -1e9

    def ingest(self, msg: ChatMessage) -> Optional[ChatSpikeEvent]:
        sec = int(msg.timestamp_s)
        weight, keywords = score_message_hype_weight(msg.text)
        if weight <= 0:
            return None

        self._buckets[sec] = self._buckets.get(sec, 0.0) + weight
        self._recent_messages.append((msg.timestamp_s, msg.text, keywords))

        # Prune old buckets outside baseline window
        cutoff = sec - self.baseline_window_s - self.burst_window_s
        stale = [k for k in self._buckets if k < cutoff]
        for k in stale:
            del self._buckets[k]

        return self.evaluate(msg.timestamp_s)

    def evaluate(self, now_s: float) -> Optional[ChatSpikeEvent]:
        if now_s - self._last_trigger_s < self.cooldown_s:
            return None

        now_sec = int(now_s)
        burst_msgs = [m for m in self._recent_messages if now_s - m[0] <= self.burst_window_s]
        if len(burst_msgs) < self.min_burst_messages:
            return None

        # Current burst rate (weighted messages/sec over last burst_window_s)
        burst_sum = sum(
            self._buckets.get(s, 0.0) for s in range(now_sec - self.burst_window_s + 1, now_sec + 1)
        )
        burst_rate = burst_sum / float(self.burst_window_s)

        # Baseline rates over preceding seconds (excluding current burst window)
        base_end = now_sec - self.burst_window_s
        base_start = base_end - max(20, self.baseline_window_s // 2)
        baseline_vals = [self._buckets.get(s, 0.0) for s in range(base_start, base_end + 1)]

        mean = sum(baseline_vals) / max(1, len(baseline_vals))
        variance = sum((v - mean) ** 2 for v in baseline_vals) / max(1, len(baseline_vals))
        std = max(0.35, math.sqrt(variance))
        zscore = (burst_rate - mean) / std

        if zscore < self.zscore_threshold:
            return None

        self._last_trigger_s = now_s

        kw_counts: Dict[str, int] = {}
        for _, _, kws in burst_msgs:
            for kw in kws:
                kw_counts[kw] = kw_counts.get(kw, 0) + 1
        top_kws = [k for k, _ in sorted(kw_counts.items(), key=lambda x: x[1], reverse=True)[:4]]
        samples = [text for _, text, _ in burst_msgs[-5:]]

        kw_part = f" ({', '.join(top_kws)})" if top_kws else ""
        reason = f"Live chat velocity spike {zscore:.1f}σ ({burst_rate:.1f} hype/s){kw_part}"

        return ChatSpikeEvent(
            timestamp_s=now_s,
            zscore=round(zscore, 2),
            weighted_rate_per_sec=round(burst_rate, 2),
            baseline_mean=round(mean, 2),
            top_keywords=top_kws,
            sample_messages=samples,
            trigger_reason=reason,
        )
