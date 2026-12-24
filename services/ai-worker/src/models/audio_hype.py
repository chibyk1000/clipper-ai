from __future__ import annotations

import wave
from dataclasses import dataclass
from pathlib import Path
from typing import List

import numpy as np


@dataclass
class PauseSpan:
    start_ms: int
    end_ms: int

    @property
    def duration_ms(self) -> int:
        return max(0, self.end_ms - self.start_ms)


@dataclass
class AudioHypeProfile:
    duration_ms: int
    per_second_hype: List[float]  # 0.0 .. 1.0
    spike_timestamps_ms: List[int]
    pauses: List[PauseSpan]


def analyze_audio_hype(wav_path: Path) -> AudioHypeProfile:
    """
    Analyze 16kHz mono PCM audio for:
    1. Per-second hype intensity (RMS loudness + zero-crossing pitch/scream excitement)
    2. Audio hype spikes (laughter, shouting, reactions, explosions)
    3. Clean silence / pause spans (VAD) for boundary snapping & meme cutaways
    """
    with wave.open(str(wav_path), "rb") as wf:
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if len(samples) == 0:
        return AudioHypeProfile(duration_ms=0, per_second_hype=[], spike_timestamps_ms=[], pauses=[])

    duration_ms = int(len(samples) / max(1, sr) * 1000)

    # 1. Per-second RMS + Zero Crossing Rate (captures high-pitch screams/laughter)
    total_secs = max(1, int(np.ceil(len(samples) / sr)))
    rms_sec = np.zeros(total_secs, dtype=np.float32)
    zcr_sec = np.zeros(total_secs, dtype=np.float32)
    for sec in range(total_secs):
        seg = samples[sec * sr : (sec + 1) * sr]
        if len(seg) == 0:
            continue
        rms_sec[sec] = float(np.sqrt(np.mean(seg * seg)))
        zcr_sec[sec] = float(np.mean(np.abs(np.diff(np.signbit(seg)))))

    rms_norm = rms_sec / (float(np.max(rms_sec)) + 1e-6)
    zcr_norm = zcr_sec / (float(np.max(zcr_sec)) + 1e-6)
    hype = np.clip(0.75 * rms_norm + 0.25 * zcr_norm, 0.0, 1.0)

    mean_h = float(np.mean(hype))
    std_h = float(np.std(hype)) + 1e-6
    spikes: List[int] = []
    for sec, val in enumerate(hype):
        z = (float(val) - mean_h) / std_h
        if z >= 1.25 and float(val) >= 0.55:
            # Avoid clustering consecutive seconds into multiple spikes
            if not spikes or (sec * 1000 - spikes[-1]) >= 4000:
                spikes.append(sec * 1000 + 500)

    # 2. Fine-grained 50ms VAD pause detection
    frame_len = max(1, int(sr * 0.05))
    frame_rms = []
    for i in range(0, len(samples), frame_len):
        chunk = samples[i : i + frame_len]
        frame_rms.append(float(np.sqrt(np.mean(chunk * chunk))) if len(chunk) else 0.0)

    arr_rms = np.array(frame_rms, dtype=np.float32)
    silence_thresh = max(0.012, float(np.percentile(arr_rms, 22)) * 1.15)

    pauses: List[PauseSpan] = []
    in_pause = False
    pause_start = 0
    for idx, val in enumerate(arr_rms):
        t_ms = idx * 50
        if val <= silence_thresh:
            if not in_pause:
                in_pause = True
                pause_start = t_ms
        else:
            if in_pause:
                in_pause = False
                if t_ms - pause_start >= 180:
                    pauses.append(PauseSpan(start_ms=pause_start, end_ms=t_ms))
    if in_pause and duration_ms - pause_start >= 180:
        pauses.append(PauseSpan(start_ms=pause_start, end_ms=duration_ms))

    return AudioHypeProfile(
        duration_ms=duration_ms,
        per_second_hype=[round(float(x), 4) for x in hype],
        spike_timestamps_ms=spikes,
        pauses=pauses,
    )
