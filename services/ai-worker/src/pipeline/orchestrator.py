from __future__ import annotations

import shutil
import traceback
from pathlib import Path
from typing import Dict, List

from ..config import WorkerConfig
from ..db import (
    fetch_default_brand_kit,
    fetch_meme_assets,
    fetch_project,
    fetch_workspace_feedback,
    get_conn,
    record_hype_events,
    save_generated_clip,
    settle_or_refund_credits,
    update_project_stage,
)
from ..ffmpeg_utils import extract_audio_wav
from ..models.asr import WordTimestamp, transcribe_audio
from ..models.audio_hype import PauseSpan, analyze_audio_hype
from ..models.catching import find_high_catching_moments
from ..models.meme_director import PlannedMemeInsert, plan_meme_inserts
from ..models.reranker import FeedbackSample, rerank_candidates_for_workspace
from ..models.vision import analyze_visual_salience, plan_reframe_for_clip
from ..storage import StorageClient
from .ingest import ingest_source_media
from .render import render_vertical_clip_with_memes


def _ensure_local_memes(
    planned: List[PlannedMemeInsert],
    storage: StorageClient,
    meme_cache_dir: Path,
) -> Dict[str, Path]:
    meme_cache_dir.mkdir(parents=True, exist_ok=True)
    local_map: Dict[str, Path] = {}
    for ins in planned:
        if ins.meme_asset_id in local_map:
            continue
        dest = meme_cache_dir / f"{ins.meme_asset_id}.mp4"
        if not dest.exists() and storage.exists(ins.meme_video_r2_key):
            storage.download_file(ins.meme_video_r2_key, dest)
        if dest.exists():
            local_map[ins.meme_asset_id] = dest
    return local_map


def process_project(project_id: str, config: WorkerConfig) -> None:
    storage = StorageClient(config)
    project = fetch_project(config.database_url, project_id)
    if not project:
        raise ValueError(f"Project {project_id} not found")

    workspace_id = str(project["workspace_id"])
    settings = project.get("settings") or {}
    target_clips = int(settings.get("targetClipCount", 3))
    min_clip_s = max(10, min(180, int(settings.get("minClipSeconds", 15))))
    max_clip_s = max(min_clip_s, min(180, int(settings.get("maxClipSeconds", 60))))
    req_layout = str(settings.get("layoutMode", "auto"))
    meme_intensity = str(settings.get("memeIntensity", "viral"))
    caption_preset = str(settings.get("captionPreset", "streamer_neon"))
    topic_prompt = settings.get("topicPrompt")
    override_facecam = settings.get("facecamBox")
    campaign_id = settings.get("campaignId")
    campaign_plan: Optional[Dict[str, Any]] = None
    campaign_image_path: Optional[Path] = None
    campaign_image_r2_key: Optional[str] = None

    brand_kit = fetch_default_brand_kit(config.database_url, workspace_id)
    plan_tier = str(project.get("plan_tier") or "free")
    if plan_tier == "free":
        watermark_text = "Clipper AI"
    else:
        watermark_text = (brand_kit or {}).get("watermark_text") or None
    if not settings.get("captionPreset") and brand_kit and brand_kit.get("caption_preset_id"):
        caption_preset = str(brand_kit["caption_preset_id"])
    target_resolution = "720p" if plan_tier == "free" else ("4K" if plan_tier in ("streamer_pro", "agency") else "1080p")

    job_dir = config.work_dir / f"project_{project_id}"
    if job_dir.exists():
        shutil.rmtree(job_dir, ignore_errors=True)
    job_dir.mkdir(parents=True, exist_ok=True)

    if campaign_id:
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT * FROM campaigns WHERE id = %s AND workspace_id = %s",
                    (str(campaign_id), workspace_id),
                )
                camp_row = cur.fetchone()
        if camp_row:
            campaign_plan = camp_row.get("draft_plan") or None
            if not topic_prompt and campaign_plan and campaign_plan.get("summary"):
                topic_prompt = str(campaign_plan["summary"])[:240]
            img_r2_key = camp_row.get("generated_image_r2_key")
            if img_r2_key:
                campaign_image_r2_key = str(img_r2_key)
                try:
                    campaign_image_path = job_dir / "campaign_overlay.png"
                    storage.download_file(img_r2_key, campaign_image_path)
                except Exception:
                    campaign_image_path = None

    try:
        # Stage 1: PROBING & INGEST
        update_project_stage(config.database_url, project_id, "PROBING", 12, "Probing stream / video metadata...")
        ingested = ingest_source_media(
            source_type=project["source_type"],
            source_url=project.get("source_url"),
            source_r2_key=project.get("source_r2_key"),
            work_dir=job_dir,
            storage=storage,
            max_height=config.max_ingest_height,
        )
        duration_ms = ingested.metadata.duration_ms
        duration_sec = max(1, duration_ms // 1000)

        # Cache ingested URL/stream source to R2 so future clip renders & edits never re-hit YouTube!
        if not project.get("source_r2_key") and ingested.local_video_path.exists():
            try:
                if ingested.local_video_path.stat().st_size <= 2 * 1024 * 1024 * 1024:
                    cached_source_key = f"projects/{project_id}/source.mp4"
                    storage.upload_file(ingested.local_video_path, cached_source_key, content_type="video/mp4")
                    with get_conn(config.database_url) as conn:
                        with conn.cursor() as cur:
                            cur.execute(
                                "UPDATE projects SET source_r2_key = %s, updated_at = NOW() WHERE id = %s",
                                (cached_source_key, project_id),
                            )
                        conn.commit()
            except Exception as cache_exc:
                print(f"[orchestrator] Non-fatal source R2 cache skip: {cache_exc}")

        # Settle actual duration against reserved credits
        settle_or_refund_credits(config.database_url, workspace_id, project_id, actual_seconds=duration_sec)

        # Stage 2: EXTRACT_SIGNALS
        update_project_stage(
            config.database_url,
            project_id,
            "EXTRACT_SIGNALS",
            24,
            f"Extracting 16kHz audio & visual salience ({duration_sec}s source)...",
            duration_seconds=duration_sec,
        )
        wav_path = extract_audio_wav(ingested.local_video_path, job_dir / "audio.wav")
        audio_hype = analyze_audio_hype(wav_path)
        visual_profile = analyze_visual_salience(ingested.local_video_path, sample_fps=2.0)

        # Stage 3: TRANSCRIBING
        update_project_stage(config.database_url, project_id, "TRANSCRIBING", 40, "Running AI word-level transcription...")
        words, asr_used = transcribe_audio(wav_path, config)
        transcript_key = f"projects/{project_id}/transcript.json"
        storage.upload_json(
            {"provider": asr_used, "durationMs": duration_ms, "words": [w.to_dict() for w in words]},
            transcript_key,
        )

        # Stage 4: FIND_CATCHING
        update_project_stage(
            config.database_url,
            project_id,
            "FIND_CATCHING",
            56,
            f"Scoring high-catching moments ({asr_used} + Audio Hype + Visual Action)...",
            transcript_r2_key=transcript_key,
        )
        # Discover up to 20 non-overlapping moments across the entire video:
        # Top `target_clips` are rendered immediately; the rest are saved as one-click renderable candidates!
        discovery_count = max(target_clips, 20)
        all_candidates = find_high_catching_moments(
            words=words,
            audio_hype=audio_hype,
            visual=visual_profile,
            duration_ms=duration_ms,
            config=config,
            target_count=discovery_count,
            min_clip_s=min_clip_s,
            max_clip_s=max_clip_s,
            topic_prompt=topic_prompt,
        )

        # Apply personalized workspace Virality Reranker when feedback history exists
        fb_rows = fetch_workspace_feedback(config.database_url, workspace_id)
        if len(fb_rows) >= 2:
            fb_samples = [
                FeedbackSample(
                    hook_narrative=float((r.get("score_breakdown") or {}).get("hookNarrative", 75)),
                    audio_hype=float((r.get("score_breakdown") or {}).get("audioHype", 75)),
                    visual_action=float((r.get("score_breakdown") or {}).get("visualAction", 70)),
                    chat_velocity=float((r.get("score_breakdown") or {}).get("chatVelocity", 70)),
                    label_weight=float(r.get("score_delta", 1.0)),
                )
                for r in fb_rows
            ]
            all_candidates = rerank_candidates_for_workspace(all_candidates, fb_samples)

        candidates = all_candidates[:target_clips]
        extra_candidates = all_candidates[target_clips:]

        # Persist detected hype events for timeline visibility
        hype_rows = [
            {
                "timestamp_ms": sp,
                "audio_hype_score": audio_hype.per_second_hype[min(len(audio_hype.per_second_hype) - 1, sp // 1000)]
                if audio_hype.per_second_hype
                else 0.8,
                "visual_action_score": visual_profile.per_second_action[
                    min(len(visual_profile.per_second_action) - 1, sp // 1000)
                ]
                if visual_profile.per_second_action
                else 0.6,
                "trigger_reason": "Audio/Vocal hype spike",
                "promoted_to_clip": any(c.start_ms <= sp <= c.end_ms for c in candidates),
            }
            for sp in audio_hype.spike_timestamps_ms
        ]
        record_hype_events(config.database_url, project_id, hype_rows)

        # Stage 5: FETCH_SEGMENTS & MEME_DIRECTING
        update_project_stage(
            config.database_url,
            project_id,
            "MEME_DIRECTING",
            72,
            f"AI Meme Director placing beat-synced memes across {len(candidates)} high-catching clips...",
        )
        meme_assets = fetch_meme_assets(config.database_url, workspace_id)
        used_meme_ids: set[str] = set()
        meme_cache_dir = config.work_dir / "meme_cache"

        # Clear previous clips if re-running project
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM clips WHERE project_id = %s", (project_id,))
            conn.commit()

        # Stage 6 & 7: REFRAMING & RENDERING per clip
        total_c = max(1, len(candidates))
        for idx, cand in enumerate(candidates, start=1):
            clip_dur_ms = max(1000, cand.end_ms - cand.start_ms)
            rel_words = [
                WordTimestamp(
                    text=w.text,
                    start_ms=max(0, w.start_ms - cand.start_ms),
                    end_ms=max(50, w.end_ms - cand.start_ms),
                    speaker=w.speaker,
                    confidence=w.confidence,
                )
                for w in words
                if w.end_ms > cand.start_ms and w.start_ms < cand.end_ms
            ]
            rel_pauses = [
                PauseSpan(
                    start_ms=max(0, p.start_ms - cand.start_ms),
                    end_ms=min(clip_dur_ms, p.end_ms - cand.start_ms),
                )
                for p in audio_hype.pauses
                if p.end_ms > cand.start_ms and p.start_ms < cand.end_ms
            ]
            s_sec, e_sec = cand.start_ms // 1000, max(cand.start_ms // 1000 + 1, cand.end_ms // 1000)
            clip_hype = audio_hype.per_second_hype[s_sec:e_sec]

            planned_memes = plan_meme_inserts(
                clip_words=rel_words,
                clip_pauses=rel_pauses,
                clip_audio_hype=clip_hype,
                clip_duration_ms=clip_dur_ms,
                meme_assets=meme_assets,
                intensity=meme_intensity,
                used_meme_ids=used_meme_ids,
            )

            update_project_stage(
                config.database_url,
                project_id,
                "REFRAMING",
                76 + int((idx - 1) / total_c * 10),
                f"Reframing clip {idx}/{total_c} (Facecam / Active Speaker)...",
            )
            reframe = plan_reframe_for_clip(
                video_path=ingested.local_video_path,
                start_ms=cand.start_ms,
                end_ms=cand.end_ms,
                requested_layout=req_layout,
                config=config,
                override_facecam_box=override_facecam,
            )

            update_project_stage(
                config.database_url,
                project_id,
                "RENDERING",
                84 + int((idx / total_c) * 14),
                f"Compositing clip {idx}/{total_c} ({len(planned_memes)} meme inserts + captions)...",
            )
            meme_local_files = _ensure_local_memes(planned_memes, storage, meme_cache_dir)
            clip_work = job_dir / f"clip_{idx}"
            out_mp4 = clip_work / f"clip_{idx}.mp4"
            out_jpg = clip_work / f"clip_{idx}.jpg"

            render_vertical_clip_with_memes(
                source_video=ingested.local_video_path,
                start_ms=cand.start_ms,
                end_ms=cand.end_ms,
                layout_mode=reframe.layout_mode,
                facecam_box=reframe.facecam_box,
                crop_keyframes=reframe.crop_keyframes,
                clip_words=rel_words,
                caption_preset_id=caption_preset,
                meme_inserts=planned_memes,
                meme_local_files=meme_local_files,
                out_video_path=out_mp4,
                out_thumb_path=out_jpg,
                work_dir=clip_work,
                watermark_text=watermark_text,
                target_resolution=target_resolution,
                ffmpeg_threads=config.ffmpeg_threads,
                campaign_plan=campaign_plan,
                campaign_image_path=campaign_image_path,
            )

            video_key = f"projects/{project_id}/clips/clip_{idx}.mp4"
            thumb_key = f"projects/{project_id}/clips/clip_{idx}.jpg"
            storage.upload_file(out_mp4, video_key, content_type="video/mp4")
            storage.upload_file(out_jpg, thumb_key, content_type="image/jpeg")

            save_generated_clip(
                database_url=config.database_url,
                project_id=project_id,
                clip_data={
                    "title": cand.title,
                    "hook_summary": cand.hook_summary,
                    "start_ms": cand.start_ms,
                    "end_ms": cand.end_ms,
                    "catch_score": cand.catch_score,
                    "score_breakdown": cand.score_breakdown,
                    "layout_mode": reframe.layout_mode,
                    "facecam_box": reframe.facecam_box,
                    "crop_keyframes": reframe.crop_keyframes,
                    "caption_style": {
                        "presetId": caption_preset,
                        **(
                            {
                                "overlayConfig": {
                                    "enableImageOverlay": bool(campaign_plan.get("enableImageOverlay", True)),
                                    "imageR2Key": campaign_image_r2_key,
                                    "imagePlacement": campaign_plan.get("imagePlacement", "bottom_right_watermark"),
                                    "imageOpacity": float(campaign_plan.get("imageOpacity", 0.9)),
                                    "imageScalePct": float(campaign_plan.get("imageScalePct", 42)),
                                    **(
                                        {"imageOffsetX": int(round(float(campaign_plan["imageOffsetX"])))}
                                        if campaign_plan.get("imageOffsetX") is not None
                                        else {}
                                    ),
                                    **(
                                        {"imageOffsetY": int(round(float(campaign_plan["imageOffsetY"])))}
                                        if campaign_plan.get("imageOffsetY") is not None
                                        else {}
                                    ),
                                    "imageStartPct": float(campaign_plan.get("imageStartPct", 0)),
                                    "imageDurationSec": float(campaign_plan.get("imageDurationSec", 0)),
                                    "enableHookOverlay": bool(campaign_plan.get("enableHookOverlay", False)),
                                    "hookText": str(campaign_plan.get("hookText") or ""),
                                    "enableBadgeOverlay": bool(campaign_plan.get("enableBadgeOverlay", False)),
                                    "badgeText": str(campaign_plan.get("badgeText") or ""),
                                    "enableCtaOverlay": bool(campaign_plan.get("enableCtaOverlay", False)),
                                    "ctaText": str(campaign_plan.get("ctaText") or ""),
                                    "textOverlays": list(campaign_plan.get("textOverlays") or []),
                                }
                            }
                            if campaign_plan
                            else {}
                        ),
                    },
                    "edited_words": [
                        {"text": w.text, "startMs": w.start_ms, "endMs": w.end_ms, "speaker": w.speaker}
                        for w in rel_words
                    ],
                    "meme_intensity": meme_intensity,
                    "video_r2_key": video_key,
                    "thumbnail_r2_key": thumb_key,
                },
                meme_inserts=[
                    {
                        "meme_asset_id": m.meme_asset_id,
                        "trigger_ms": m.trigger_ms,
                        "duration_ms": m.duration_ms,
                        "insert_mode": m.insert_mode,
                        "audio_mix_mode": m.audio_mix_mode,
                        "position_box": m.position_box,
                        "ai_rationale": m.ai_rationale,
                    }
                    for m in planned_memes
                ],
            )

        # Save all additional detected moments as fast-access unrendered candidates
        base_overlay_block = (
            {
                "overlayConfig": {
                    "enableImageOverlay": bool(campaign_plan.get("enableImageOverlay", True)),
                    "imageR2Key": campaign_image_r2_key,
                    "imagePlacement": campaign_plan.get("imagePlacement", "bottom_right_watermark"),
                    "imageOpacity": float(campaign_plan.get("imageOpacity", 0.9)),
                    "imageScalePct": float(campaign_plan.get("imageScalePct", 42)),
                    **(
                        {"imageOffsetX": int(round(float(campaign_plan["imageOffsetX"])))}
                        if campaign_plan.get("imageOffsetX") is not None
                        else {}
                    ),
                    **(
                        {"imageOffsetY": int(round(float(campaign_plan["imageOffsetY"])))}
                        if campaign_plan.get("imageOffsetY") is not None
                        else {}
                    ),
                    "imageStartPct": float(campaign_plan.get("imageStartPct", 0)),
                    "imageDurationSec": float(campaign_plan.get("imageDurationSec", 0)),
                    "enableHookOverlay": bool(campaign_plan.get("enableHookOverlay", False)),
                    "hookText": str(campaign_plan.get("hookText") or ""),
                    "enableBadgeOverlay": bool(campaign_plan.get("enableBadgeOverlay", False)),
                    "badgeText": str(campaign_plan.get("badgeText") or ""),
                    "enableCtaOverlay": bool(campaign_plan.get("enableCtaOverlay", False)),
                    "ctaText": str(campaign_plan.get("ctaText") or ""),
                    "textOverlays": list(campaign_plan.get("textOverlays") or []),
                }
            }
            if campaign_plan
            else {}
        )
        for cand in extra_candidates:
            rel_words = [
                WordTimestamp(
                    text=w.text,
                    start_ms=max(0, w.start_ms - cand.start_ms),
                    end_ms=max(50, w.end_ms - cand.start_ms),
                    speaker=w.speaker,
                    confidence=w.confidence,
                )
                for w in words
                if w.end_ms > cand.start_ms and w.start_ms < cand.end_ms
            ]
            save_generated_clip(
                database_url=config.database_url,
                project_id=project_id,
                clip_data={
                    "title": cand.title,
                    "hook_summary": cand.hook_summary,
                    "start_ms": cand.start_ms,
                    "end_ms": cand.end_ms,
                    "catch_score": cand.catch_score,
                    "score_breakdown": cand.score_breakdown,
                    "layout_mode": req_layout,
                    "facecam_box": override_facecam,
                    "crop_keyframes": None,
                    "caption_style": {
                        "presetId": caption_preset,
                        **base_overlay_block,
                    },
                    "edited_words": [
                        {"text": w.text, "startMs": w.start_ms, "endMs": w.end_ms, "speaker": w.speaker}
                        for w in rel_words
                    ],
                    "meme_intensity": meme_intensity,
                    "video_r2_key": None,
                    "thumbnail_r2_key": None,
                },
                meme_inserts=[],
                render_status="candidate",
            )

        extra_note = (
            f" + {len(extra_candidates)} more detected moments ready to render"
            if extra_candidates
            else ""
        )
        update_project_stage(
            config.database_url,
            project_id,
            "COMPLETED",
            100,
            f"Rendered top {len(candidates)} clips{extra_note}.",
        )
    except Exception as exc:
        traceback.print_exc()
        settle_or_refund_credits(config.database_url, workspace_id, project_id, actual_seconds=None, refund_all=True)
        update_project_stage(
            config.database_url,
            project_id,
            "FAILED",
            0,
            "Pipeline failed — reserved credits refunded.",
            error_message=str(exc)[:500],
        )
        raise
    finally:
        shutil.rmtree(job_dir, ignore_errors=True)


def rerender_single_clip(clip_id: str, config: WorkerConfig) -> None:
    """Fast re-render for a single clip after user edits layout, captions, trim, or meme inserts."""
    storage = StorageClient(config)
    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT c.*, p.source_type, p.source_url, p.source_r2_key, p.workspace_id, p.settings AS project_settings, w.plan_tier
                FROM clips c
                JOIN projects p ON p.id = c.project_id
                JOIN workspaces w ON w.id = p.workspace_id
                WHERE c.id = %s
                """,
                (clip_id,),
            )
            clip = cur.fetchone()
            if not clip:
                raise ValueError(f"Clip {clip_id} not found")

            cur.execute("UPDATE clips SET render_status = 'rendering', updated_at = NOW() WHERE id = %s", (clip_id,))
            cur.execute(
                """
                SELECT cmi.*, ma.title AS meme_title, ma.video_r2_key AS meme_video_r2_key,
                       ma.chroma_key_hex AS meme_chroma_key_hex
                FROM clip_meme_inserts cmi
                JOIN meme_assets ma ON ma.id = cmi.meme_asset_id
                WHERE cmi.clip_id = %s
                ORDER BY cmi.trigger_ms ASC
                """,
                (clip_id,),
            )
            insert_rows = cur.fetchall()
        conn.commit()

    work_dir = config.work_dir / f"rerender_{clip_id}"
    shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        ingested = ingest_source_media(
            source_type=clip["source_type"],
            source_url=clip.get("source_url"),
            source_r2_key=clip.get("source_r2_key"),
            work_dir=work_dir,
            storage=storage,
            max_height=config.max_ingest_height,
        )
        # Opportunistically cache source MP4 to R2 on older URL projects so subsequent renders are instant
        if not clip.get("source_r2_key") and ingested.local_video_path.exists():
            try:
                if ingested.local_video_path.stat().st_size <= 2 * 1024 * 1024 * 1024:
                    cached_source_key = f"projects/{clip['project_id']}/source.mp4"
                    storage.upload_file(ingested.local_video_path, cached_source_key, content_type="video/mp4")
                    with get_conn(config.database_url) as conn:
                        with conn.cursor() as cur:
                            cur.execute(
                                "UPDATE projects SET source_r2_key = %s, updated_at = NOW() WHERE id = %s",
                                (cached_source_key, clip["project_id"]),
                            )
                        conn.commit()
            except Exception:
                pass
        planned = [
            PlannedMemeInsert(
                meme_asset_id=str(r["meme_asset_id"]),
                meme_title=r["meme_title"],
                meme_video_r2_key=r["meme_video_r2_key"],
                trigger_ms=int(r["trigger_ms"]),
                duration_ms=int(r["duration_ms"]),
                insert_mode=r["insert_mode"],
                chroma_key_hex=r.get("meme_chroma_key_hex"),
                audio_mix_mode=r["audio_mix_mode"],
                position_box=r.get("position_box"),
                ai_rationale=r.get("ai_rationale") or "",
            )
            for r in insert_rows
        ]
        words = [
            WordTimestamp(
                text=str(w["text"]),
                start_ms=int(w["startMs"]),
                end_ms=int(w["endMs"]),
                speaker=str(w.get("speaker", "S0")),
            )
            for w in (clip.get("edited_words") or [])
        ]

        # First-time render of a candidate or custom clip: auto-reframe + optionally plan AI memes!
        resolved_layout = str(clip.get("layout_mode") or "auto")
        resolved_facecam = clip.get("facecam_box")
        resolved_keyframes = clip.get("crop_keyframes")
        if resolved_layout == "auto" or not resolved_keyframes:
            reframe = plan_reframe_for_clip(
                video_path=ingested.local_video_path,
                start_ms=int(clip["start_ms"]),
                end_ms=int(clip["end_ms"]),
                requested_layout=resolved_layout,
                config=config,
                override_facecam_box=resolved_facecam,
            )
            resolved_layout = reframe.layout_mode
            resolved_facecam = reframe.facecam_box
            resolved_keyframes = reframe.crop_keyframes

        meme_intensity = str(clip.get("meme_intensity") or "off")
        if not planned and not clip.get("video_r2_key") and meme_intensity != "off":
            clip_dur_ms = max(1000, int(clip["end_ms"]) - int(clip["start_ms"]))
            ws_memes = fetch_meme_assets(config.database_url, str(clip["workspace_id"]))
            planned = plan_meme_inserts(
                clip_words=words,
                clip_pauses=[],
                clip_audio_hype=[],
                clip_duration_ms=clip_dur_ms,
                meme_assets=ws_memes,
                intensity=meme_intensity,
                used_meme_ids=set(),
            )
            if planned:
                import json as _json

                with get_conn(config.database_url) as conn:
                    with conn.cursor() as cur:
                        for ins in planned:
                            cur.execute(
                                """
                                INSERT INTO clip_meme_inserts (
                                  clip_id, meme_asset_id, trigger_ms, duration_ms, insert_mode,
                                  audio_mix_mode, position_box, ai_rationale
                                ) VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s)
                                """,
                                (
                                    clip_id,
                                    ins.meme_asset_id,
                                    int(ins.trigger_ms),
                                    int(ins.duration_ms),
                                    ins.insert_mode,
                                    ins.audio_mix_mode,
                                    _json.dumps(ins.position_box) if ins.position_box else None,
                                    ins.ai_rationale,
                                ),
                            )
                    conn.commit()

        meme_files = _ensure_local_memes(planned, storage, config.work_dir / "meme_cache")
        caption_style = clip.get("caption_style") or {}
        preset_id = caption_style.get("presetId", "streamer_neon")
        overlay_cfg = caption_style.get("overlayConfig")
        overlay_img_path: Optional[Path] = None

        if isinstance(overlay_cfg, dict):
            r2_key = overlay_cfg.get("imageR2Key")
            if r2_key and overlay_cfg.get("enableImageOverlay", True):
                try:
                    overlay_img_path = work_dir / "clip_overlay.png"
                    storage.download_file(str(r2_key), overlay_img_path)
                except Exception:
                    overlay_img_path = None
        else:
            # Inherit project campaign overlays if clip doesn't have a custom override yet
            proj_settings = clip.get("project_settings") or {}
            camp_id = proj_settings.get("campaignId")
            if camp_id:
                with get_conn(config.database_url) as conn:
                    with conn.cursor() as cur:
                        cur.execute("SELECT * FROM campaigns WHERE id = %s", (str(camp_id),))
                        c_row = cur.fetchone()
                if c_row:
                    overlay_cfg = c_row.get("draft_plan") or None
                    if c_row.get("generated_image_r2_key"):
                        try:
                            overlay_img_path = work_dir / "clip_overlay.png"
                            storage.download_file(str(c_row["generated_image_r2_key"]), overlay_img_path)
                        except Exception:
                            overlay_img_path = None

        out_mp4 = work_dir / "rerendered.mp4"
        out_jpg = work_dir / "rerendered.jpg"

        plan_tier = str(clip.get("plan_tier") or "free")
        target_res = "720p" if plan_tier == "free" else ("4K" if plan_tier in ("streamer_pro", "agency") else "1080p")

        render_vertical_clip_with_memes(
            source_video=ingested.local_video_path,
            start_ms=int(clip["start_ms"]),
            end_ms=int(clip["end_ms"]),
            layout_mode=resolved_layout,
            facecam_box=resolved_facecam,
            crop_keyframes=resolved_keyframes,
            clip_words=words,
            caption_preset_id=preset_id,
            meme_inserts=planned,
            meme_local_files=meme_files,
            out_video_path=out_mp4,
            out_thumb_path=out_jpg,
            work_dir=work_dir,
            watermark_text="Clipper AI" if plan_tier == "free" else None,
            target_resolution=target_res,
            ffmpeg_threads=config.ffmpeg_threads,
            campaign_plan=overlay_cfg if isinstance(overlay_cfg, dict) else None,
            campaign_image_path=overlay_img_path,
        )

        video_key = f"projects/{clip['project_id']}/clips/{clip_id}.mp4"
        thumb_key = f"projects/{clip['project_id']}/clips/{clip_id}.jpg"
        storage.upload_file(out_mp4, video_key, content_type="video/mp4")
        storage.upload_file(out_jpg, thumb_key, content_type="image/jpeg")

        import json as _json_out

        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE clips
                    SET video_r2_key = %s,
                        thumbnail_r2_key = %s,
                        layout_mode = %s,
                        facecam_box = %s::jsonb,
                        crop_keyframes = %s::jsonb,
                        render_status = 'ready',
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (
                        video_key,
                        thumb_key,
                        resolved_layout,
                        _json_out.dumps(resolved_facecam) if resolved_facecam else None,
                        _json_out.dumps(resolved_keyframes) if resolved_keyframes else None,
                        clip_id,
                    ),
                )
            conn.commit()
    except Exception:
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("UPDATE clips SET render_status = 'failed', updated_at = NOW() WHERE id = %s", (clip_id,))
            conn.commit()
        raise
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
