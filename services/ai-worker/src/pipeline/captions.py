from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Sequence

from ..models.asr import WordTimestamp
from ..models.meme_director import PlannedMemeInsert


@dataclass(frozen=True)
class AssPreset:
    font_name: str
    font_size: int
    primary_bgr: str     # ASS &H00BBGGRR
    highlight_bgr: str   # ASS &H00BBGGRR
    outline_bgr: str
    outline_width: int
    margin_v: int        # pixels from bottom on 1920px canvas
    uppercase: bool
    words_per_chunk: int


ASS_PRESETS: Dict[str, AssPreset] = {
    "hormozi_pop": AssPreset(
        font_name="DejaVu Sans",
        font_size=76,
        primary_bgr="&H00FFFFFF",
        highlight_bgr="&H0015CCFA",  # #FACC15 yellow
        outline_bgr="&H00000000",
        outline_width=7,
        margin_v=460,
        uppercase=True,
        words_per_chunk=3,
    ),
    "streamer_neon": AssPreset(
        font_name="DejaVu Sans",
        font_size=74,
        primary_bgr="&H00FFFFFF",
        highlight_bgr="&H0018FC53",  # #53FC18 Kick neon green
        outline_bgr="&H000B0909",
        outline_width=7,
        margin_v=520,
        uppercase=True,
        words_per_chunk=3,
    ),
    "highlight_box": AssPreset(
        font_name="DejaVu Sans",
        font_size=66,
        primary_bgr="&H00FFFFFF",
        highlight_bgr="&H00F755A8",  # #A855F7 violet
        outline_bgr="&H00000000",
        outline_width=5,
        margin_v=430,
        uppercase=False,
        words_per_chunk=4,
    ),
    "minimal_clean": AssPreset(
        font_name="DejaVu Sans",
        font_size=56,
        primary_bgr="&H00F5F4F4",
        highlight_bgr="&H00F8BD38",  # #38BDF8 sky blue
        outline_bgr="&H000B0909",
        outline_width=4,
        margin_v=390,
        uppercase=False,
        words_per_chunk=5,
    ),
}


def _format_ass_time(ms: int) -> str:
    ms = max(0, int(ms))
    cs = (ms // 10) % 100
    secs = (ms // 1000) % 60
    mins = (ms // 60000) % 60
    hrs = ms // 3600000
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def _escape_ass_text(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "\\{").replace("}", "\\}").replace("\n", " ")


def shift_words_for_cutaways(
    clip_words: Sequence[WordTimestamp],
    meme_inserts: Sequence[PlannedMemeInsert],
) -> List[WordTimestamp]:
    """
    Whenever a 'cutaway_full' meme pauses/slices the main video at trigger_ms for duration_ms,
    every caption word starting at or after trigger_ms MUST shift forward by +duration_ms
    so animated karaoke captions remain 100% lip-synced after returning from the meme!
    """
    cutaways = sorted(
        [m for m in meme_inserts if m.insert_mode == "cutaway_full"],
        key=lambda m: m.trigger_ms,
    )
    if not cutaways:
        return list(clip_words)

    shifted: List[WordTimestamp] = []
    for w in clip_words:
        offset = 0
        for cut in cutaways:
            if w.start_ms >= cut.trigger_ms:
                offset += cut.duration_ms
        shifted.append(
            WordTimestamp(
                text=w.text,
                start_ms=w.start_ms + offset,
                end_ms=w.end_ms + offset,
                speaker=w.speaker,
                confidence=w.confidence,
            )
        )
    return shifted


def generate_ass_subtitles(
    clip_words: Sequence[WordTimestamp],
    meme_inserts: Sequence[PlannedMemeInsert],
    preset_id: str,
    out_ass_path: Path,
) -> Path:
    """Generate a 1080x1920 word-by-word highlighted .ASS karaoke subtitle script."""
    preset = ASS_PRESETS.get(preset_id, ASS_PRESETS["streamer_neon"])
    aligned_words = shift_words_for_cutaways(clip_words, meme_inserts)

    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,{preset.font_name},{preset.font_size},{preset.primary_bgr},{preset.highlight_bgr},{preset.outline_bgr},&H80000000,-1,0,0,0,100,100,0,0,1,{preset.outline_width},2,2,70,70,{preset.margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines: List[str] = [header]

    chunk_size = preset.words_per_chunk
    for i in range(0, len(aligned_words), chunk_size):
        chunk = aligned_words[i : i + chunk_size]
        if not chunk:
            continue
        # Emit one dialogue line per active word in the chunk for crisp karaoke pop highlight
        for active_idx, active_word in enumerate(chunk):
            start_str = _format_ass_time(active_word.start_ms)
            end_ms = (
                chunk[active_idx + 1].start_ms
                if active_idx + 1 < len(chunk)
                else max(active_word.end_ms, active_word.start_ms + 120)
            )
            end_str = _format_ass_time(max(active_word.start_ms + 60, end_ms))

            rendered_tokens = []
            for idx, w in enumerate(chunk):
                raw_txt = w.text.upper() if preset.uppercase else w.text
                safe_txt = _escape_ass_text(raw_txt)
                if idx == active_idx:
                    rendered_tokens.append(
                        f"{{\\c{preset.highlight_bgr}\\fscx112\\fscy112\\t(0,90,\\fscx100\\fscy100)}}{safe_txt}{{\\r}}"
                    )
                else:
                    rendered_tokens.append(safe_txt)

            dialogue = f"Dialogue: 0,{start_str},{end_str},Default,,0,0,0,,{' '.join(rendered_tokens)}\n"
            lines.append(dialogue)

    out_ass_path.parent.mkdir(parents=True, exist_ok=True)
    out_ass_path.write_text("".join(lines), encoding="utf-8")
    return out_ass_path
