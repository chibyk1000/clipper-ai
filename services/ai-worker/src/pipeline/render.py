from __future__ import annotations

import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

from ..ffmpeg_utils import ffmpeg_has_filter, probe_video, resolve_ffmpeg_binaries
from ..models.asr import WordTimestamp
from ..models.meme_director import PlannedMemeInsert
from .captions import generate_ass_subtitles


@dataclass
class RenderOutput:
    video_path: Path
    thumbnail_path: Path
    final_duration_ms: int


def _escape_ffmpeg_filter_path(path: Path) -> str:
    return (
        str(path.resolve())
        .replace("\\", "/")
        .replace(":", "\\:")
        .replace("'", "\\'")
        .replace("[", "\\[")
        .replace("]", "\\]")
    )


def _build_reframe_filter(
    layout_mode: str,
    src_w: int,
    src_h: int,
    facecam_box: Optional[Dict[str, float]],
    crop_keyframes: Optional[List[Dict[str, float]]],
) -> str:
    """
    Build FFmpeg filter chain converting [0:v] into a normalized 1080x1920 30fps [base_v] canvas.
    """
    if layout_mode == "facecam_gameplay":
        box = facecam_box or {"x": 0.72, "y": 0.04, "w": 0.25, "h": 0.30}
        fx = max(0, min(src_w - 64, int(box["x"] * src_w)))
        fy = max(0, min(src_h - 64, int(box["y"] * src_h)))
        fw = max(64, min(src_w - fx, int(box["w"] * src_w)))
        fh = max(64, min(src_h - fy, int(box["h"] * src_h)))

        # Top 1080x720 = Streamer Facecam | Bottom 1080x1200 = Gameplay Action
        return (
            f"[0:v]fps=30,split=2[v_cam_in][v_game_in];"
            f"[v_cam_in]crop={fw}:{fh}:{fx}:{fy},scale=1080:720:force_original_aspect_ratio=increase,"
            f"crop=1080:720,setsar=1[v_top];"
            f"[v_game_in]scale=1080:1200:force_original_aspect_ratio=increase,"
            f"crop=1080:1200,setsar=1[v_bot];"
            f"[v_top][v_bot]vstack=inputs=2,format=yuv420p[base_v]"
        )

    if layout_mode == "split_duo":
        half_w = max(64, src_w // 2)
        return (
            f"[0:v]fps=30,split=2[v_l][v_r];"
            f"[v_l]crop={half_w}:{src_h}:0:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1[v_top];"
            f"[v_r]crop={half_w}:{src_h}:{half_w}:0,scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960,setsar=1[v_bot];"
            f"[v_top][v_bot]vstack=inputs=2,format=yuv420p[base_v]"
        )

    if layout_mode == "fill_blur":
        return (
            f"[0:v]fps=30,split=2[v_bg_in][v_fg_in];"
            f"[v_bg_in]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2,setsar=1[v_bg];"
            f"[v_fg_in]scale=1080:-2:force_original_aspect_ratio=decrease,setsar=1[v_fg];"
            f"[v_bg][v_fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p[base_v]"
        )

    # Default: single_track (9:16 active speaker dynamic crop using smoothed keyframes)
    crop_w = min(src_w, max(64, int(round(src_h * 9 / 16))))
    max_x = max(0, src_w - crop_w)

    if crop_keyframes and len(crop_keyframes) >= 2 and max_x > 0:
        # Build piecewise-linear FFmpeg crop x expression from smoothed keyframes
        pts = sorted(crop_keyframes, key=lambda k: float(k.get("tMs", 0)))[:12]
        expr = str(max(0, min(max_x, int(round(float(pts[-1].get("cx", 0.5)) * src_w - crop_w / 2.0)))))
        for i in range(len(pts) - 2, -1, -1):
            t0 = float(pts[i].get("tMs", 0)) / 1000.0
            t1 = max(t0 + 0.05, float(pts[i + 1].get("tMs", 1000)) / 1000.0)
            x0 = max(0, min(max_x, int(round(float(pts[i].get("cx", 0.5)) * src_w - crop_w / 2.0))))
            x1 = max(0, min(max_x, int(round(float(pts[i + 1].get("cx", 0.5)) * src_w - crop_w / 2.0))))
            seg_expr = f"{x0}+({x1}-{x0})*clip((t-{t0:.3f})/{(t1 - t0):.3f}\\,0\\,1)"
            expr = f"if(lt(t\\,{t1:.3f})\\,{seg_expr}\\,{expr})"
        return (
            f"[0:v]fps=30,crop={crop_w}:{src_h}:x='{expr}':y=0,"
            f"scale=1080:1920:flags=lanczos,setsar=1,format=yuv420p[base_v]"
        )

    avg_cx = 0.5
    if crop_keyframes:
        avg_cx = sum(float(k.get("cx", 0.5)) for k in crop_keyframes) / len(crop_keyframes)
    crop_x = max(0, min(max_x, int(round(avg_cx * src_w - crop_w / 2.0))))
    return (
        f"[0:v]fps=30,crop={crop_w}:{src_h}:{crop_x}:0,"
        f"scale=1080:1920:flags=lanczos,setsar=1,format=yuv420p[base_v]"
    )


def render_vertical_clip_with_memes(
    source_video: Path,
    start_ms: int,
    end_ms: int,
    layout_mode: str,
    facecam_box: Optional[Dict[str, float]],
    crop_keyframes: Optional[List[Dict[str, float]]],
    clip_words: Sequence[WordTimestamp],
    caption_preset_id: str,
    meme_inserts: Sequence[PlannedMemeInsert],
    meme_local_files: Dict[str, Path],
    out_video_path: Path,
    out_thumb_path: Path,
    work_dir: Path,
    watermark_text: Optional[str] = None,
    target_resolution: str = "1080p",
    ffmpeg_threads: int = 0,
    campaign_plan: Optional[Dict[str, object]] = None,
    campaign_image_path: Optional[Path] = None,
) -> RenderOutput:
    """
    Production FFmpeg vertical compositor:
    1. Trims & reframes the main clip into a crisp 1080x1920 30fps base clip (preserving audio).
    2. Applies overlay memes (greenscreen_chroma via colorkey, pip_overlay with audio mix).
    3. Splices cutaway_full memes cleanly at their beat timestamps via FFmpeg concat.
    4. Burns word-level animated karaoke .ASS captions (auto-shifted for cutaways).
    5. Extracts a high-res cover thumbnail JPG.
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    work_dir.mkdir(parents=True, exist_ok=True)
    out_video_path.parent.mkdir(parents=True, exist_ok=True)
    out_thumb_path.parent.mkdir(parents=True, exist_ok=True)

    meta = probe_video(source_video)
    clip_dur_s = max(1.0, (end_ms - start_ms) / 1000.0)

    # Step 1: Produce normalized 1080x1920 base clip with overlays (greenscreen / PiP)
    base_stage_path = work_dir / "stage1_reframed.mp4"
    reframe_filter = _build_reframe_filter(layout_mode, meta.width, meta.height, facecam_box, crop_keyframes)

    overlay_memes = [
        m for m in meme_inserts
        if m.insert_mode in ("greenscreen_chroma", "pip_overlay") and m.meme_asset_id in meme_local_files
    ]
    cutaway_memes = sorted(
        [
            m for m in meme_inserts
            if m.insert_mode == "cutaway_full" and m.meme_asset_id in meme_local_files
        ],
        key=lambda m: m.trigger_ms,
    )

    inputs: List[str] = [
        "-ss", f"{start_ms / 1000.0:.3f}",
        "-t", f"{clip_dur_s:.3f}",
        "-i", str(source_video),
    ]
    filter_parts: List[str] = [reframe_filter]
    if meta.has_audio:
        filter_parts.append("[0:a]aresample=48000,aformat=channel_layouts=stereo[base_a]")
    else:
        filter_parts.append(f"anullsrc=r=48000:cl=stereo:d={clip_dur_s:.3f}[base_a]")

    cur_v = "base_v"
    audio_mix_labels = ["[base_a]"]

    for idx, meme in enumerate(overlay_memes, start=1):
        meme_path = meme_local_files[meme.meme_asset_id]
        meme_meta = probe_video(meme_path)
        inputs.extend(["-i", str(meme_path)])

        t0 = max(0.0, meme.trigger_ms / 1000.0)
        t1 = min(clip_dur_s, (meme.trigger_ms + meme.duration_ms) / 1000.0)
        dur = max(0.3, t1 - t0)
        box = meme.position_box or {"x": 0.56, "y": 0.08, "w": 0.38, "h": 0.24}
        mw = max(120, int(box["w"] * 1080) // 2 * 2)
        mh = max(120, int(box["h"] * 1920) // 2 * 2)
        mx = max(0, min(1080 - mw, int(box["x"] * 1080)))
        my = max(0, min(1920 - mh, int(box["y"] * 1920)))

        if meme.insert_mode == "greenscreen_chroma":
            key_hex = (meme.chroma_key_hex or "00FF00").lstrip("#")
            filter_parts.append(
                f"[{idx}:v]trim=0:{dur:.3f},setpts=PTS-STARTPTS+{t0:.3f}/TB,"
                f"fps=30,scale={mw}:{mh}:force_original_aspect_ratio=decrease,"
                f"colorkey=0x{key_hex}:0.30:0.12[mv{idx}]"
            )
        else:
            filter_parts.append(
                f"[{idx}:v]trim=0:{dur:.3f},setpts=PTS-STARTPTS+{t0:.3f}/TB,"
                f"fps=30,scale={mw}:{mh}:force_original_aspect_ratio=increase,crop={mw}:{mh},setsar=1[mv{idx}]"
            )

        next_v = f"ov{idx}"
        filter_parts.append(
            f"[{cur_v}][mv{idx}]overlay=x={mx}:y={my}:enable='between(t,{t0:.3f},{t1:.3f})':eof_action=pass[{next_v}]"
        )
        cur_v = next_v

        if meme_meta.has_audio:
            delay_ms = int(t0 * 1000)
            filter_parts.append(
                f"[{idx}:a]atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,aresample=48000,"
                f"aformat=channel_layouts=stereo,volume=0.85,adelay={delay_ms}|{delay_ms}[ma{idx}]"
            )
            audio_mix_labels.append(f"[ma{idx}]")

    if len(audio_mix_labels) > 1:
        filter_parts.append(
            f"{''.join(audio_mix_labels)}amix=inputs={len(audio_mix_labels)}:duration=first:dropout_transition=0:normalize=0[stage1_a]"
        )
        cur_a = "stage1_a"
    else:
        cur_a = "base_a"

    thread_args: List[str] = ["-threads", str(ffmpeg_threads)] if ffmpeg_threads > 0 else []

    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            *inputs,
            "-filter_complex",
            ";".join(filter_parts),
            "-map",
            f"[{cur_v}]",
            "-map",
            f"[{cur_a}]",
            *thread_args,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            str(base_stage_path),
        ],
        capture_output=True,
        check=True,
    )

    # Step 2: Splice cutaway_full memes cleanly at their exact beat timestamps
    spliced_path = base_stage_path
    if cutaway_memes:
        spliced_path = work_dir / "stage2_cutaways.mp4"
        base_meta = probe_video(base_stage_path)
        base_dur_s = max(1.0, base_meta.duration_ms / 1000.0)

        cut_inputs: List[str] = ["-i", str(base_stage_path)]
        cut_filters: List[str] = []
        concat_streams: List[str] = []
        seg_idx = 0
        cursor_s = 0.0

        for m_idx, meme in enumerate(cutaway_memes, start=1):
            trigger_s = max(cursor_s + 0.4, min(base_dur_s - 0.4, meme.trigger_ms / 1000.0))
            meme_path = meme_local_files[meme.meme_asset_id]
            meme_meta = probe_video(meme_path)
            meme_dur_s = min(meme.duration_ms / 1000.0, max(0.5, meme_meta.duration_ms / 1000.0))
            cut_inputs.extend(["-i", str(meme_path)])

            # Main video segment before cutaway
            cut_filters.append(
                f"[0:v]trim=start={cursor_s:.3f}:end={trigger_s:.3f},setpts=PTS-STARTPTS,fps=30,setsar=1[cv{seg_idx}];"
                f"[0:a]atrim=start={cursor_s:.3f}:end={trigger_s:.3f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[ca{seg_idx}]"
            )
            concat_streams.append(f"[cv{seg_idx}][ca{seg_idx}]")
            seg_idx += 1

            # Cutaway meme video full-screen 1080x1920
            cut_filters.append(
                f"[{m_idx}:v]trim=start=0:end={meme_dur_s:.3f},setpts=PTS-STARTPTS,fps=30,"
                f"scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,format=yuv420p[cv{seg_idx}]"
            )
            if meme_meta.has_audio:
                cut_filters.append(
                    f"[{m_idx}:a]atrim=start=0:end={meme_dur_s:.3f},asetpts=PTS-STARTPTS,"
                    f"aresample=48000,aformat=channel_layouts=stereo[ca{seg_idx}]"
                )
            else:
                cut_filters.append(f"anullsrc=r=48000:cl=stereo:d={meme_dur_s:.3f}[ca{seg_idx}]")
            concat_streams.append(f"[cv{seg_idx}][ca{seg_idx}]")
            seg_idx += 1
            cursor_s = trigger_s

        # Remainder of main video after final cutaway
        if base_dur_s - cursor_s > 0.25:
            cut_filters.append(
                f"[0:v]trim=start={cursor_s:.3f}:end={base_dur_s:.3f},setpts=PTS-STARTPTS,fps=30,setsar=1[cv{seg_idx}];"
                f"[0:a]atrim=start={cursor_s:.3f}:end={base_dur_s:.3f},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[ca{seg_idx}]"
            )
            concat_streams.append(f"[cv{seg_idx}][ca{seg_idx}]")
            seg_idx += 1

        cut_filters.append(f"{''.join(concat_streams)}concat=n={seg_idx}:v=1:a=1[out_v][out_a]")

        subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                *cut_inputs,
                "-filter_complex",
                ";".join(cut_filters),
                "-map",
                "[out_v]",
                "-map",
                "[out_a]",
                *thread_args,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-pix_fmt",
                "yuv420p",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                str(spliced_path),
            ],
            capture_output=True,
            check=True,
        )

    # Step 3: Burn animated karaoke .ASS captions + optional AI Campaign overlays & generated promo image
    spliced_meta = probe_video(spliced_path)
    spliced_dur_ms = max(1000, spliced_meta.duration_ms)
    spliced_dur_s = spliced_dur_ms / 1000.0

    ass_path = work_dir / "captions.ass"
    generate_ass_subtitles(
        clip_words,
        meme_inserts,
        caption_preset_id,
        ass_path,
        campaign_plan=campaign_plan,
        clip_duration_ms=spliced_dur_ms,
    )

    vf_parts: List[str] = []
    if (clip_words or campaign_plan) and ffmpeg_has_filter("ass"):
        vf_parts.append(f"ass='{_escape_ffmpeg_filter_path(ass_path)}'")
    if watermark_text and ffmpeg_has_filter("drawtext"):
        safe_wm = watermark_text.replace(":", " ").replace("'", "")
        vf_parts.append(
            f"drawtext=text='{safe_wm}':fontcolor=white@0.48:fontsize=28:x=w-tw-28:y=32"
        )

    crf_val = "20" if target_resolution == "4K" else "22"
    img_enabled = bool(campaign_plan.get("enableImageOverlay", True)) if campaign_plan else False
    has_campaign_img = bool(
        img_enabled and campaign_plan and campaign_image_path and campaign_image_path.exists()
    )

    if has_campaign_img and campaign_image_path is not None and campaign_plan is not None:
        placement = str(campaign_plan.get("imagePlacement") or "bottom_right_watermark")
        start_pct = float(campaign_plan.get("imageStartPct") or 0)
        img_dur = float(campaign_plan.get("imageDurationSec") or 0)
        opacity = max(0.2, min(1.0, float(campaign_plan.get("imageOpacity") or 0.90)))
        scale_pct = max(10.0, min(100.0, float(campaign_plan.get("imageScalePct") or 42)))
        # Scale by width up to 100% of 1080px canvas so wide logos stay bold and crisp!
        wm_w = max(120, min(1040, int(round(1080 * (scale_pct / 100.0))) // 2 * 2))
        max_h = 720

        raw_ox = campaign_plan.get("imageOffsetX")
        raw_oy = campaign_plan.get("imageOffsetY")

        def _px(val: Any, default_px: int, lo: int, hi: int) -> int:
            if val is None or val == "":
                return default_px
            try:
                return max(lo, min(hi, int(round(float(val)))))
            except (TypeError, ValueError):
                return default_px

        if placement == "top_left_watermark":
            ox, oy = _px(raw_ox, 36, -540, 900), _px(raw_oy, 96, -960, 1600)
            pos_x, pos_y = f"{ox}", f"{oy}"
        elif placement in ("top_right_watermark", "top_right_badge"):
            ox, oy = _px(raw_ox, 36, -540, 900), _px(raw_oy, 96, -960, 1600)
            pos_x, pos_y = f"W-w-({ox})", f"{oy}"
        elif placement == "top_center":
            ox, oy = _px(raw_ox, 0, -540, 540), _px(raw_oy, 96, -960, 1600)
            pos_x, pos_y = f"(W-w)/2{ox:+d}", f"{oy}"
        elif placement == "bottom_left_watermark":
            ox, oy = _px(raw_ox, 36, -540, 900), _px(raw_oy, 260, -960, 1600)
            pos_x, pos_y = f"{ox}", f"H-h-({oy})"
        elif placement == "bottom_right_watermark":
            ox, oy = _px(raw_ox, 36, -540, 900), _px(raw_oy, 260, -960, 1600)
            pos_x, pos_y = f"W-w-({ox})", f"H-h-({oy})"
        elif placement == "bottom_center":
            ox, oy = _px(raw_ox, 0, -540, 540), _px(raw_oy, 260, -960, 1600)
            pos_x, pos_y = f"(W-w)/2{ox:+d}", f"H-h-({oy})"
        elif placement == "center":
            ox, oy = _px(raw_ox, 0, -540, 540), _px(raw_oy, 0, -960, 960)
            pos_x, pos_y = f"(W-w)/2{ox:+d}", f"(H-h)/2{oy:+d}"
        elif placement == "top_banner":
            wm_w = max(wm_w, 860)
            ox, oy = _px(raw_ox, 0, -540, 540), _px(raw_oy, 110, -960, 1600)
            pos_x, pos_y = f"(W-w)/2{ox:+d}", f"{oy}"
        elif placement == "end_card":
            wm_w = max(wm_w, 780)
            ox, oy = _px(raw_ox, 0, -540, 540), _px(raw_oy, 260, -960, 1600)
            pos_x, pos_y = f"(W-w)/2{ox:+d}", f"H-h-({oy})"
        else:  # bottom_card
            ox, oy = _px(raw_ox, 36, -540, 900), _px(raw_oy, 260, -960, 1600)
            pos_x, pos_y = f"W-w-({ox})", f"H-h-({oy})"

        if img_dur <= 0:
            t0, t1 = 0.0, spliced_dur_s
        elif placement == "top_banner":
            t0, t1 = 0.2, min(spliced_dur_s, max(2.5, img_dur))
        elif placement == "end_card":
            t0, t1 = max(0.0, spliced_dur_s - max(3.0, img_dur)), spliced_dur_s
        else:
            t0 = max(0.0, min(spliced_dur_s - 2.0, spliced_dur_s * (start_pct / 100.0)))
            t1 = min(spliced_dur_s, t0 + max(2.5, img_dur))

        base_chain = "[0:v]" + (",".join(vf_parts) if vf_parts else "null") + "[v_txt]"
        # Scale proportionally to target width while capping extreme vertical height
        img_chain = (
            f"[1:v]scale={wm_w}:{max_h}:force_original_aspect_ratio=decrease:flags=lanczos,"
            f"format=rgba,colorchannelmixer=aa={opacity:.2f}[c_img]"
        )
        ov_chain = (
            f"[v_txt][c_img]overlay=x={pos_x}:y={pos_y}:enable='between(t,{t0:.2f},{t1:.2f})'[v_ov]"
        )
        if target_resolution == "720p":
            scale_chain = "[v_ov]scale=720:1280:flags=lanczos[v_out]"
            final_label = "[v_out]"
            fc = ";".join([base_chain, img_chain, ov_chain, scale_chain])
        else:
            final_label = "[v_ov]"
            fc = ";".join([base_chain, img_chain, ov_chain])

        final_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(spliced_path),
            "-i",
            str(campaign_image_path),
            "-filter_complex",
            fc,
            "-map",
            final_label,
            "-map",
            "0:a?",
        ]
    else:
        if target_resolution == "720p":
            vf_parts.append("scale=720:1280:flags=lanczos")
        final_cmd = [ffmpeg_bin, "-y", "-i", str(spliced_path)]
        if vf_parts:
            final_cmd.extend(["-vf", ",".join(vf_parts)])
    final_cmd.extend(
        [
            *thread_args,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            crf_val,
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
            "-movflags",
            "+faststart",
            str(out_video_path),
        ]
    )
    subprocess.run(final_cmd, capture_output=True, check=True)

    # Step 4: Extract crisp JPG cover thumbnail
    final_meta = probe_video(out_video_path)
    thumb_t = min(1.5, max(0.2, final_meta.duration_ms / 4000.0))
    subprocess.run(
        [
            ffmpeg_bin,
            "-y",
            "-ss",
            f"{thumb_t:.2f}",
            "-i",
            str(out_video_path),
            "-vframes",
            "1",
            "-q:v",
            "3",
            str(out_thumb_path),
        ],
        capture_output=True,
        check=True,
    )

    return RenderOutput(
        video_path=out_video_path,
        thumbnail_path=out_thumb_path,
        final_duration_ms=final_meta.duration_ms,
    )
