from __future__ import annotations

import shutil
import subprocess
import traceback
from pathlib import Path
from typing import List

import httpx

from ..config import WorkerConfig
from ..db import get_conn
from ..ffmpeg_utils import ffmpeg_has_filter, probe_video, resolve_ffmpeg_binaries
from ..models.asr import WordTimestamp
from ..models.generative import generate_ai_media, synthesize_voiceover_wav
from ..storage import StorageClient
from .captions import generate_ass_subtitles


def _write_viral_script(topic: str, template: str, duration_s: int, config: WorkerConfig) -> str:
    """Generate a punchy faceless short script via Gemini 2.5 Flash or structured template fallback."""
    if config.gemini_api_key and config.llm_provider != "heuristic":
        prompt = (
            f"Write a punchy, scroll-stopping {duration_s}-second vertical short-form narration script "
            f"for a '{template}' faceless video about: {topic}. "
            f"Start with an immediate 2-second hook. Output ONLY spoken narration text (no stage directions)."
        )
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{config.gemini_model}:generateContent"
        try:
            resp = httpx.post(
                url,
                params={"key": config.gemini_api_key},
                json={"contents": [{"parts": [{"text": prompt}]}]},
                timeout=30.0,
            )
            resp.raise_for_status()
            text = resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
            if len(text) >= 20:
                return text
        except Exception:
            pass

    if template == "viral_ranking":
        return (
            f"Wait until you see number one! Top 5 insane facts about {topic}. "
            f"Number 5 will shock you right away. Number 4 nobody talks about. "
            f"Number 3 completely changed the game. Number 2 broke the internet. "
            f"And number 1 is the craziest moment of all!"
        )
    if template == "text_story":
        return (
            f"You will not believe the message I just got about {topic}. "
            f"At first I thought it was a joke. Then they sent the screenshot. "
            f"Everything went completely silent for ten seconds. Would you have replied?"
        )
    return (
        f"Stop scrolling! Here is what nobody tells you about {topic}. "
        f"Most people completely miss the biggest twist right in front of them. "
        f"Once you see how it actually works, you will never look at it the same way again!"
    )


def _align_script_words(script: str, duration_ms: int) -> List[WordTimestamp]:
    tokens = [t.strip() for t in script.split() if t.strip()]
    if not tokens:
        return []
    usable_ms = max(1000, duration_ms - 500)
    per_word = max(160, usable_ms // len(tokens))
    words: List[WordTimestamp] = []
    cur = 200
    for tok in tokens:
        end = min(duration_ms - 100, cur + max(120, per_word - 35))
        words.append(WordTimestamp(text=tok, start_ms=cur, end_ms=max(cur + 80, end)))
        cur += per_word
        if cur >= duration_ms - 200:
            break
    return words


def process_ai_generation(generation_id: str, config: WorkerConfig) -> None:
    """Process a single Viblo-style AI Image/Video generation (Nano Banana Pro/2, Seedance 2.5, Kling 4.0, Wan 3)."""
    storage = StorageClient(config)
    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM ai_generations WHERE id = %s", (generation_id,))
            gen = cur.fetchone()
            if not gen:
                raise ValueError(f"Generation {generation_id} not found")
            cur.execute(
                "UPDATE ai_generations SET status = 'generating', updated_at = NOW() WHERE id = %s",
                (generation_id,),
            )
        conn.commit()

    work_dir = config.work_dir / f"gen_{generation_id}"
    shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)

    try:
        ref_path = None
        if gen.get("reference_image_key") and storage.exists(gen["reference_image_key"]):
            ref_path = work_dir / "ref_image.png"
            storage.download_file(gen["reference_image_key"], ref_path)

        res = generate_ai_media(
            model_id=gen["model_id"],
            kind=gen["kind"],
            prompt=gen["prompt"],
            resolution=gen["resolution"],
            aspect_ratio=gen.get("aspect_ratio") or "9:16",
            duration_seconds=int(gen.get("duration_seconds") or 5),
            work_dir=work_dir,
            config=config,
            reference_image=ref_path,
        )

        ext = ".png" if gen["kind"] == "image" else ".mp4"
        ctype = "image/png" if gen["kind"] == "image" else "video/mp4"
        out_key = f"generations/{gen['workspace_id']}/{generation_id}{ext}"
        thumb_key = f"generations/{gen['workspace_id']}/{generation_id}_thumb.jpg"

        storage.upload_file(res.output_path, out_key, content_type=ctype)
        storage.upload_file(res.thumbnail_path, thumb_key, content_type="image/jpeg")

        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE ai_generations
                    SET status = 'completed',
                        output_r2_key = %s,
                        thumbnail_r2_key = %s,
                        provider_used = %s,
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (out_key, thumb_key, res.provider_used, generation_id),
                )
            conn.commit()
    except Exception as exc:
        traceback.print_exc()
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE ai_generations SET status = 'failed', error_message = %s, updated_at = NOW() WHERE id = %s",
                    (str(exc)[:400], generation_id),
                )
            conn.commit()
        raise
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def process_faceless_short(short_id: str, config: WorkerConfig) -> None:
    """
    Viblo-style Faceless Shorts Pipeline:
    1. Generate punchy viral script (Gemini 2.5 Flash / template)
    2. Synthesize AI voiceover (ElevenLabs / macOS say / audio track)
    3. Generate AI visuals with Seedance 2.5 / Kling 4.0 / Wan 3 (+ Nano Banana scene frame)
    4. Composite 1080x1920 vertical short with template layout (split-screen / ranking / captions)
    """
    storage = StorageClient(config)
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()

    def _set_stage(status: str, progress: int, msg: str, script: str | None = None) -> None:
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE faceless_shorts
                    SET status = %s,
                        progress = %s,
                        stage_message = %s,
                        generated_script = COALESCE(%s, generated_script),
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (status, progress, msg, script, short_id),
                )
            conn.commit()

    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM faceless_shorts WHERE id = %s", (short_id,))
            short = cur.fetchone()
    if not short:
        raise ValueError(f"Faceless short {short_id} not found")

    work_dir = config.work_dir / f"faceless_{short_id}"
    shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)

    try:
        dur_s = max(10, min(60, int(short.get("duration_seconds") or 20)))
        _set_stage("scripting", 20, "Writing viral hook & narration script...")
        script = _write_viral_script(short["topic_or_script"], short["template"], dur_s, config)

        _set_stage("generating", 45, f"Synthesizing voiceover & generating {short['video_model_id']} scenes...", script=script)
        voice_wav = synthesize_voiceover_wav(script, short["voice_preset"], work_dir / "voice.wav", dur_s)

        # Generate key visual frame (FLUX.1 schnell) + motion clip (Wan 2.2 / LTX-Video)
        img_res = generate_ai_media(
            model_id=short["image_model_id"],
            kind="image",
            prompt=f"{short['title']}: {short['topic_or_script']}",
            resolution="1K",
            aspect_ratio="9:16",
            duration_seconds=5,
            work_dir=work_dir / "img",
            config=config,
        )
        vid_res = generate_ai_media(
            model_id=short["video_model_id"],
            kind="video",
            prompt=f"{short['title']} — {short['topic_or_script']}",
            resolution="480p" if short["video_model_id"] in {"seedance-2.5", "ltx-video"} else "720p",
            aspect_ratio="9:16",
            duration_seconds=min(8, dur_s),
            work_dir=work_dir / "vid",
            config=config,
            reference_image=img_res.output_path,
        )

        _set_stage("rendering", 78, "Compositing 1080x1920 vertical short & animated captions...")
        ass_path = work_dir / "captions.ass"
        words = _align_script_words(script, dur_s * 1000)
        generate_ass_subtitles(words, [], short["caption_preset"], ass_path)

        out_mp4 = work_dir / "faceless_final.mp4"
        out_jpg = work_dir / "faceless_thumb.jpg"
        thread_args = ["-threads", str(config.ffmpeg_threads)] if config.ffmpeg_threads > 0 else []

        escaped_ass = (
            str(ass_path.resolve())
            .replace("\\", "/")
            .replace(":", "\\:")
            .replace("'", "\\'")
            .replace("[", "\\[")
            .replace("]", "\\]")
        )

        vf_steps = [
            "fps=30",
            "scale=1080:1920:force_original_aspect_ratio=increase",
            "crop=1080:1920",
            "setsar=1",
        ]
        if short["template"] == "viral_ranking" and ffmpeg_has_filter("drawtext"):
            vf_steps.append(
                "drawbox=x=40:y=80:w=360:h=92:color=0x09090B@0.82:t=fill,"
                "drawtext=text='TOP 5 RANKING':fontcolor=0x53FC18:fontsize=40:x=68:y=108"
            )
        if words and ffmpeg_has_filter("ass"):
            vf_steps.append(f"ass='{escaped_ass}'")
        vf_steps.append("format=yuv420p")

        subprocess.run(
            [
                ffmpeg_bin, "-y",
                "-stream_loop", "-1", "-i", str(vid_res.output_path),
                "-i", str(voice_wav),
                "-t", str(dur_s),
                "-vf", ",".join(vf_steps),
                "-map", "0:v:0",
                "-map", "1:a:0",
                *thread_args,
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart",
                str(out_mp4),
            ],
            capture_output=True,
            check=True,
        )

        subprocess.run(
            [ffmpeg_bin, "-y", "-ss", "1.0", "-i", str(out_mp4), "-vframes", "1", "-q:v", "3", str(out_jpg)],
            capture_output=True,
            check=True,
        )

        vid_key = f"faceless/{short['workspace_id']}/{short_id}.mp4"
        thumb_key = f"faceless/{short['workspace_id']}/{short_id}.jpg"
        storage.upload_file(out_mp4, vid_key, content_type="video/mp4")
        storage.upload_file(out_jpg, thumb_key, content_type="image/jpeg")

        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE faceless_shorts
                    SET status = 'completed',
                        progress = 100,
                        stage_message = 'Faceless short ready to export & publish!',
                        video_r2_key = %s,
                        thumbnail_r2_key = %s,
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (vid_key, thumb_key, short_id),
                )
            conn.commit()
    except Exception as exc:
        traceback.print_exc()
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE faceless_shorts SET status = 'failed', error_message = %s, updated_at = NOW() WHERE id = %s",
                    (str(exc)[:400], short_id),
                )
            conn.commit()
        raise
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def process_campaign_image(campaign_id: str, config: WorkerConfig) -> None:
    """Generate the AI visual promo overlay card for a drafted campaign and upload to R2."""
    storage = StorageClient(config)
    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM campaigns WHERE id = %s", (campaign_id,))
            camp = cur.fetchone()
    if not camp:
        raise ValueError(f"Campaign {campaign_id} not found")

    plan = camp.get("draft_plan") or {}
    image_prompt = str(
        plan.get("imagePrompt")
        or f"Bold promotional graphic badge for {camp['name']}, dark obsidian neon studio aesthetic"
    )
    placement = str(plan.get("imagePlacement") or "bottom_card")
    aspect = "16:9" if placement in ("top_banner", "end_card") else "1:1"
    model_id = str(camp.get("image_model_id") or "flux-schnell")

    work_dir = config.work_dir / f"campaign_{campaign_id}"
    shutil.rmtree(work_dir, ignore_errors=True)
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        res = generate_ai_media(
            model_id=model_id,
            kind="image",
            prompt=image_prompt,
            resolution="1K",
            aspect_ratio=aspect,
            duration_seconds=3,
            work_dir=work_dir,
            config=config,
        )
        img_key = f"campaigns/{camp['workspace_id']}/{campaign_id}.png"
        thumb_key = f"campaigns/{camp['workspace_id']}/{campaign_id}_thumb.jpg"
        storage.upload_file(res.output_path, img_key, content_type="image/png")
        storage.upload_file(res.thumbnail_path, thumb_key, content_type="image/jpeg")

        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE campaigns
                    SET status = 'ready',
                        generated_image_r2_key = %s,
                        generated_thumb_r2_key = %s,
                        error_message = NULL,
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (img_key, thumb_key, campaign_id),
                )
            conn.commit()
    except Exception as exc:
        traceback.print_exc()
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE campaigns SET status = 'ready', error_message = %s, updated_at = NOW() WHERE id = %s",
                    (str(exc)[:300], campaign_id),
                )
            conn.commit()
        raise
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


def process_campaign_draft(campaign_id: str, config: WorkerConfig, generate_image: bool = False) -> None:
    """
    Analyze any campaign brief with self-hosted open-source DeepSeek-R1-Distill-Qwen-7B on Modal GPU,
    save the drafted dynamic rules/overlays/captions, and optionally generate the campaign image.
    """
    import json
    from ..models.deepseek_llm import draft_campaign_with_deepseek

    with get_conn(config.database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM campaigns WHERE id = %s", (campaign_id,))
            camp = cur.fetchone()
    if not camp:
        raise ValueError(f"Campaign {campaign_id} not found")

    existing_plan = camp.get("draft_plan") or {}
    try:
        new_name, merged_plan, model_used = draft_campaign_with_deepseek(
            requirements_text=str(camp.get("requirements_text") or ""),
            existing_plan=existing_plan,
            explicit_name=None,
        )

        final_name = camp["name"]
        if new_name and (not final_name or final_name.endswith("Campaign") or len(final_name) < 4):
            final_name = new_name

        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE campaigns
                    SET name = %s,
                        draft_plan = %s::jsonb,
                        ai_model_used = COALESCE(%s, ai_model_used),
                        status = %s,
                        error_message = NULL,
                        updated_at = NOW()
                    WHERE id = %s
                    """,
                    (
                        final_name,
                        json.dumps(merged_plan),
                        model_used,
                        "drafting" if generate_image else "ready",
                        campaign_id,
                    ),
                )
            conn.commit()

        if generate_image:
            process_campaign_image(campaign_id, config)
    except Exception as exc:
        traceback.print_exc()
        with get_conn(config.database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE campaigns SET status = 'ready', error_message = %s, updated_at = NOW() WHERE id = %s",
                    (f"DeepSeek draft notice: {str(exc)[:260]}", campaign_id),
                )
            conn.commit()
        raise
