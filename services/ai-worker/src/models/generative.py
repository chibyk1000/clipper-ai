from __future__ import annotations

import base64
import os
import shutil
import subprocess
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

import cv2
import httpx
import numpy as np

from ..config import WorkerConfig
from ..ffmpeg_utils import ffmpeg_has_filter, resolve_ffmpeg_binaries


@dataclass
class GeneratedMediaResult:
    output_path: Path
    thumbnail_path: Path
    provider_used: str
    width: int
    height: int


RESOLUTION_DIMS = {
    ("2K", "9:16"): (1152, 2048),
    ("2K", "16:9"): (2048, 1152),
    ("2K", "1:1"): (2048, 2048),
    ("1K", "9:16"): (768, 1344),
    ("1K", "16:9"): (1344, 768),
    ("1K", "1:1"): (1024, 1024),
    ("480p", "9:16"): (480, 854),
    ("480p", "16:9"): (854, 480),
    ("480p", "1:1"): (480, 480),
    ("720p", "9:16"): (720, 1280),
    ("720p", "16:9"): (1280, 720),
    ("720p", "1:1"): (720, 720),
    ("1080p", "9:16"): (1080, 1920),
    ("1080p", "16:9"): (1920, 1080),
    ("1080p", "1:1"): (1080, 1080),
}

FAL_ENDPOINTS = {
    "seedance-2.5": "fal-ai/bytedance/seedance/v2.5/text-to-video",
    "kling-4.0": "fal-ai/kling-video/v4/pro/text-to-video",
    "wan-3": "fal-ai/wan/v3/text-to-video",
}

GOOGLE_IMAGE_MODELS = {
    "nano-banana-pro": "gemini-3-pro-image-preview",
    "nano-banana-2": "gemini-2.5-flash-image-preview",
}

RUNWARE_API_URL = "https://api.runware.ai/v1"

RUNWARE_IMAGE_MODELS = {
    "flux-schnell": "runware:100@1",
    "nano-banana-pro": "google:nano-banana@3",
    "nano-banana-2": "google:nano-banana@2.1",
}

RUNWARE_VIDEO_MODELS = {
    "seedance-2.5": "bytedance:seedance@2.5-flash",
    "kling-4.0": "klingai:kling-video@4.0",
    "wan-3": "alibaba:happywan@0",
    "wan-2.2": "alibaba:wan@2.2",
    "ltx-video": "lightricks:ltx@video",
}


def _resolve_runware_air(model_id: str, kind: str) -> Optional[str]:
    env_key = f"RUNWARE_MODEL_{model_id.upper().replace('-', '_').replace('.', '_')}"
    override = os.getenv(env_key, "").strip()
    if override:
        return override
    table = RUNWARE_IMAGE_MODELS if kind == "image" else RUNWARE_VIDEO_MODELS
    return table.get(model_id)


def _try_runware_image_generation(
    model_id: str,
    prompt: str,
    width: int,
    height: int,
    out_png: Path,
    api_key: str,
) -> Optional[str]:
    """Generate an image via Runware Serverless REST API (https://api.runware.ai/v1)."""
    if not api_key:
        return None
    air_model = _resolve_runware_air(model_id, "image")
    if not air_model:
        return None

    # Runware imageInference expects width/height in multiples of 64 (512..2048)
    rw_w = min(2048, max(512, (width // 64) * 64))
    rw_h = min(2048, max(512, (height // 64) * 64))
    task_uuid = str(uuid.uuid4())
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = [
        {
            "taskType": "imageInference",
            "taskUUID": task_uuid,
            "model": air_model,
            "positivePrompt": prompt,
            "width": rw_w,
            "height": rw_h,
            "outputType": "URL",
            "outputFormat": "PNG",
            "numberResults": 1,
        }
    ]
    try:
        resp = httpx.post(RUNWARE_API_URL, headers=headers, json=payload, timeout=90.0)
        resp.raise_for_status()
        items = resp.json().get("data") or []
        for item in items:
            image_url = item.get("imageURL")
            if image_url:
                img_bytes = httpx.get(image_url, timeout=60.0).content
                out_png.write_bytes(img_bytes)
                return f"runware-{model_id}"
    except Exception:
        return None
    return None


def _try_runware_video_generation(
    model_id: str,
    prompt: str,
    width: int,
    height: int,
    duration_seconds: int,
    out_mp4: Path,
    api_key: str,
) -> Optional[str]:
    """Generate a video via Runware Serverless Async Video API + getResponse polling."""
    if not api_key:
        return None
    air_model = _resolve_runware_air(model_id, "video")
    if not air_model:
        return None

    task_uuid = str(uuid.uuid4())
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    submit_payload = [
        {
            "taskType": "videoInference",
            "taskUUID": task_uuid,
            "deliveryMethod": "async",
            "model": air_model,
            "positivePrompt": prompt,
            "duration": max(4, min(10, int(duration_seconds))),
            "width": (width // 16) * 16,
            "height": (height // 16) * 16,
            "outputType": "URL",
            "outputFormat": "MP4",
            "numberResults": 1,
        }
    ]
    try:
        submit = httpx.post(RUNWARE_API_URL, headers=headers, json=submit_payload, timeout=45.0)
        submit.raise_for_status()

        # Check if Runware returned videoURL immediately; otherwise poll getResponse
        initial_items = submit.json().get("data") or []
        for item in initial_items:
            if item.get("videoURL"):
                out_mp4.write_bytes(httpx.get(item["videoURL"], timeout=120.0).content)
                return f"runware-{model_id}"

        poll_payload = [{"taskType": "getResponse", "taskUUID": task_uuid}]
        for _ in range(90):
            time.sleep(3)
            poll = httpx.post(RUNWARE_API_URL, headers=headers, json=poll_payload, timeout=30.0)
            poll.raise_for_status()
            body = poll.json()
            if body.get("errors"):
                return None
            for item in body.get("data") or []:
                status = str(item.get("status") or "").lower()
                if item.get("videoURL") or status == "success":
                    vid_url = item.get("videoURL")
                    if vid_url:
                        out_mp4.write_bytes(httpx.get(vid_url, timeout=120.0).content)
                        return f"runware-{model_id}"
                if status in ("error", "failed", "cancelled"):
                    return None
    except Exception:
        return None
    return None


def _resolve_dims(resolution: str, aspect_ratio: str) -> Tuple[int, int]:
    w, h = RESOLUTION_DIMS.get((resolution, aspect_ratio), (720, 1280))
    return (w // 2 * 2, h // 2 * 2)


def _try_self_hosted_flux(
    prompt: str,
    width: int,
    height: int,
    out_png: Path,
) -> Optional[str]:
    """Run Apache 2.0 FLUX.1 [schnell] locally on CUDA GPU via Hugging Face Diffusers."""
    try:
        import torch  # type: ignore
        if not torch.cuda.is_available():
            return None
        from diffusers import FluxPipeline  # type: ignore

        pipe = FluxPipeline.from_pretrained(
            "black-forest-labs/FLUX.1-schnell",
            torch_dtype=torch.bfloat16,
        )
        pipe.enable_model_cpu_offload()
        # Cap inference dims to multiples of 16 within 24GB L4 VRAM budget
        gen_w = min(1024, max(512, (width // 16) * 16))
        gen_h = min(1344, max(512, (height // 16) * 16))
        image = pipe(
            prompt,
            width=gen_w,
            height=gen_h,
            guidance_scale=0.0,
            num_inference_steps=4,
            max_sequence_length=256,
        ).images[0]
        image.save(str(out_png))
        return "self-hosted-flux-schnell-gpu"
    except Exception:
        return None


def _try_self_hosted_open_video(
    model_id: str,
    prompt: str,
    width: int,
    height: int,
    duration_seconds: int,
    out_mp4: Path,
    reference_image: Optional[Path] = None,
) -> Optional[str]:
    """Run Apache 2.0 Wan 2.2 (5B) or LTX-Video locally on CUDA GPU via Diffusers."""
    try:
        import torch  # type: ignore
        if not torch.cuda.is_available():
            return None
        from diffusers.utils import export_to_video  # type: ignore

        if model_id == "ltx-video":
            from diffusers import LTXPipeline  # type: ignore

            pipe = LTXPipeline.from_pretrained(
                "Lightricks/LTX-Video",
                torch_dtype=torch.bfloat16,
            )
            pipe.enable_model_cpu_offload()
            w = min(768, max(384, (width // 32) * 32))
            h = min(768, max(384, (height // 32) * 32))
            num_frames = min(121, max(49, (duration_seconds * 24 // 8) * 8 + 1))
            frames = pipe(
                prompt=prompt,
                negative_prompt="blurry, low quality, jittery, distorted",
                width=w,
                height=h,
                num_frames=num_frames,
                num_inference_steps=28,
            ).frames[0]
            export_to_video(frames, str(out_mp4), fps=24)
            return "self-hosted-ltx-video-gpu"

        if model_id == "wan-2.2":
            from diffusers import WanPipeline  # type: ignore

            pipe = WanPipeline.from_pretrained(
                "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
                torch_dtype=torch.bfloat16,
            )
            pipe.enable_model_cpu_offload()
            w = min(704, max(480, (width // 16) * 16))
            h = min(1280, max(480, (height // 16) * 16))
            num_frames = min(81, max(41, (duration_seconds * 16 // 4) * 4 + 1))
            frames = pipe(
                prompt=prompt,
                negative_prompt="blurry, watermark, static, worst quality",
                width=w,
                height=h,
                num_frames=num_frames,
                guidance_scale=5.0,
                num_inference_steps=30,
            ).frames[0]
            export_to_video(frames, str(out_mp4), fps=16)
            return "self-hosted-wan-2.2-gpu"
    except Exception:
        return None
    return None


def _try_google_nano_banana(
    model_id: str,
    prompt: str,
    out_png: Path,
    api_key: str,
) -> Optional[str]:
    if not api_key:
        return None
    google_model = GOOGLE_IMAGE_MODELS.get(model_id, "gemini-2.5-flash-image-preview")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{google_model}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseModalities": ["IMAGE"]},
    }
    try:
        resp = httpx.post(url, params={"key": api_key}, json=payload, timeout=90.0)
        resp.raise_for_status()
        parts = resp.json()["candidates"][0]["content"]["parts"]
        for p in parts:
            inline = p.get("inlineData") or p.get("inline_data")
            if inline and inline.get("data"):
                out_png.write_bytes(base64.b64decode(inline["data"]))
                return f"google-{google_model}"
    except Exception:
        return None
    return None


def _try_fal_video_generation(
    model_id: str,
    prompt: str,
    resolution: str,
    aspect_ratio: str,
    duration_seconds: int,
    out_mp4: Path,
    fal_key: str,
    reference_image_url: Optional[str] = None,
) -> Optional[str]:
    if not fal_key:
        return None
    endpoint = FAL_ENDPOINTS.get(model_id)
    if not endpoint:
        return None
    headers = {"Authorization": f"Key {fal_key}", "Content-Type": "application/json"}
    body: dict = {
        "prompt": prompt,
        "aspect_ratio": aspect_ratio,
        "resolution": resolution,
        "duration": str(duration_seconds),
    }
    if reference_image_url:
        body["image_url"] = reference_image_url

    try:
        submit = httpx.post(
            f"https://queue.fal.run/{endpoint}",
            headers=headers,
            json=body,
            timeout=30.0,
        )
        submit.raise_for_status()
        req_data = submit.json()
        status_url = req_data.get("status_url")
        response_url = req_data.get("response_url")
        if not status_url or not response_url:
            return None

        for _ in range(90):
            st = httpx.get(status_url, headers=headers, timeout=20.0).json()
            if st.get("status") == "COMPLETED":
                res = httpx.get(response_url, headers=headers, timeout=30.0).json()
                vid_url = (res.get("video") or {}).get("url")
                if vid_url:
                    vid_bytes = httpx.get(vid_url, timeout=120.0).content
                    out_mp4.write_bytes(vid_bytes)
                    return f"fal-{model_id}"
                return None
            if st.get("status") in ("FAILED", "CANCELLED"):
                return None
            time.sleep(3)
    except Exception:
        return None
    return None


def _render_sandbox_2k_image(
    model_id: str,
    prompt: str,
    width: int,
    height: int,
    out_png: Path,
) -> None:
    """Crisp high-res stylized preview image when no cloud image API key is configured yet."""
    y_grad = np.linspace(0, 1, height, dtype=np.float32)[:, None]
    x_grad = np.linspace(0, 1, width, dtype=np.float32)[None, :]
    zeros = np.zeros((height, width), dtype=np.float32)

    if model_id == "nano-banana-pro":
        b = np.clip(zeros + 45 + 140 * y_grad + 40 * x_grad, 0, 255)
        g = np.clip(zeros + 20 + 95 * (1 - y_grad) + 90 * x_grad, 0, 255)
        r = np.clip(zeros + 110 + 115 * (1 - x_grad), 0, 255)
    else:
        b = np.clip(zeros + 30 + 150 * x_grad, 0, 255)
        g = np.clip(zeros + 80 + 145 * (1 - y_grad), 0, 255)
        r = np.clip(zeros + 25 + 80 * y_grad, 0, 255)

    img = np.stack([b, g, r], axis=-1).astype(np.uint8)

    # Geometric lighting accents
    cx, cy = width // 2, height // 2
    cv2.circle(img, (cx, cy - height // 6), min(width, height) // 4, (24, 252, 83), 4)
    cv2.rectangle(img, (60, 60), (width - 60, height - 60), (240, 240, 245), 3)

    badge = f"{model_id.upper()}  |  {width}x{height}"
    cv2.putText(img, badge, (90, 145), cv2.FONT_HERSHEY_DUPLEX, max(1.0, width / 900.0), (24, 252, 83), 3)

    # Wrap prompt text neatly across lines
    words = prompt.strip().split()
    lines = []
    cur = []
    for w in words[:28]:
        cur.append(w)
        if len(" ".join(cur)) >= 26:
            lines.append(" ".join(cur))
            cur = []
    if cur:
        lines.append(" ".join(cur))

    font_scale = max(1.1, width / 780.0)
    y0 = cy - (len(lines) * int(55 * font_scale)) // 2
    for idx, line in enumerate(lines[:6]):
        cv2.putText(
            img,
            line,
            (95, y0 + idx * int(68 * font_scale)),
            cv2.FONT_HERSHEY_DUPLEX,
            font_scale,
            (255, 255, 255),
            3,
        )

    out_png.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(out_png), img)


def _render_sandbox_video(
    model_id: str,
    prompt: str,
    width: int,
    height: int,
    duration_seconds: int,
    out_mp4: Path,
    reference_image: Optional[Path] = None,
    ffmpeg_threads: int = 0,
) -> None:
    """
    Renders a real playable MP4 at the model's exact resolution (480p / 720p / 1080p)
    with Ken Burns zoom if an image-to-video reference frame was supplied, or kinetic plasma motion!
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    thread_args = ["-threads", str(ffmpeg_threads)] if ffmpeg_threads > 0 else []

    if reference_image and reference_image.exists():
        # Image-to-Video Ken Burns motion from Nano Banana reference frame!
        frames = max(30, duration_seconds * 30)
        v_filter = (
            f"scale={width * 2}:{height * 2}:force_original_aspect_ratio=increase,"
            f"crop={width * 2}:{height * 2},"
            f"zoompan=z='min(zoom+0.0018,1.28)':d={frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s={width}x{height}:fps=30,"
            f"format=yuv420p"
        )
        cmd = [
            ffmpeg_bin, "-y",
            "-loop", "1", "-i", str(reference_image),
            "-f", "lavfi", "-i", f"aevalsrc='0.10*sin(2*PI*140*t)+0.06*sin(2*PI*210*t)':s=48000:d={duration_seconds}",
            "-vf", v_filter,
            "-t", str(duration_seconds),
            *thread_args,
            "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
            str(out_mp4),
        ]
        subprocess.run(cmd, capture_output=True, check=True)
        return

    # Dynamic animated procedural cinema motion tuned per model palette
    palette = {
        "seedance-2.5": ("0x1E1B4B", "0x53FC18"),
        "kling-4.0": ("0x18181B", "0xFACC15"),
        "wan-3": ("0x0F172A", "0xA855F7"),
    }
    bg_c, acc_c = palette.get(model_id, ("0x18181B", "0x53FC18"))
    safe_prompt = prompt.replace(":", " ").replace("'", "")[:48]
    badge = f"{model_id.upper()} {width}x{height}"

    v_chain = (
        f"mandelbrot=size={width}x{height}:rate=30:maxiter=45:start_scale=2.6,"
        f"hue=H='2*PI*t/{max(2, duration_seconds)}',"
        f"drawbox=x=0:y=ih-130:w=iw:h=130:color={bg_c}@0.75:t=fill"
    )
    if ffmpeg_has_filter("drawtext"):
        v_chain += (
            f",drawtext=text='{badge}':fontcolor={acc_c}:fontsize={max(22, width // 22)}:x=28:y=ih-108"
            f",drawtext=text='{safe_prompt}':fontcolor=white:fontsize={max(18, width // 26)}:x=28:y=ih-58"
        )
    v_chain += ",format=yuv420p"

    a_expr = "0.14*sin(2*PI*130*t)*(0.6+0.4*sin(2*PI*0.8*t))+0.08*sin(2*PI*260*t)"
    cmd = [
        ffmpeg_bin, "-y",
        "-f", "lavfi", "-i", v_chain,
        "-f", "lavfi", "-i", f"aevalsrc='{a_expr}':s=48000:d={duration_seconds}",
        "-t", str(duration_seconds),
        *thread_args,
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        str(out_mp4),
    ]
    subprocess.run(cmd, capture_output=True, check=True)


def generate_ai_media(
    model_id: str,
    kind: str,
    prompt: str,
    resolution: str,
    aspect_ratio: str,
    duration_seconds: int,
    work_dir: Path,
    config: WorkerConfig,
    reference_image: Optional[Path] = None,
) -> GeneratedMediaResult:
    """
    Unified Viblo-style multi-model router:
    - Nano Banana Pro & 2 (2K Image): Google Gemini Image API -> Sandbox 2K fallback
    - Seedance 2.5 (480p), Kling 4.0 (720p), Wan 3 (720p/1080p): fal.ai API -> Sandbox MP4 fallback
    """
    work_dir.mkdir(parents=True, exist_ok=True)
    width, height = _resolve_dims(resolution, aspect_ratio)
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()

    runware_key = os.getenv("RUNWARE_API_KEY", "").strip()

    if kind == "image":
        out_png = work_dir / f"{model_id}.png"
        thumb_jpg = work_dir / f"{model_id}_thumb.jpg"
        provider = None
        if model_id == "flux-schnell":
            provider = _try_self_hosted_flux(prompt, width, height, out_png)
        if not provider and runware_key:
            provider = _try_runware_image_generation(
                model_id=model_id,
                prompt=prompt,
                width=width,
                height=height,
                out_png=out_png,
                api_key=runware_key,
            )
        if not provider:
            provider = _try_google_nano_banana(model_id, prompt, out_png, config.gemini_api_key)
        if not provider:
            _render_sandbox_2k_image(model_id, prompt, width, height, out_png)
            provider = f"sandbox-{model_id}"

        img = cv2.imread(str(out_png))
        if img is not None:
            th_h = 640
            th_w = max(160, int(img.shape[1] * (th_h / max(1, img.shape[0]))))
            cv2.imwrite(str(thumb_jpg), cv2.resize(img, (th_w, th_h)), [int(cv2.IMWRITE_JPEG_QUALITY), 88])
        else:
            shutil.copy2(out_png, thumb_jpg)

        return GeneratedMediaResult(
            output_path=out_png,
            thumbnail_path=thumb_jpg,
            provider_used=provider,
            width=width,
            height=height,
        )

    # Video generation (Self-hosted Wan 2.2 / LTX-Video on GPU -> Runware Serverless -> fal.ai -> Sandbox MP4)
    out_mp4 = work_dir / f"{model_id}.mp4"
    thumb_jpg = work_dir / f"{model_id}_thumb.jpg"
    provider = None
    if model_id in ("wan-2.2", "ltx-video"):
        provider = _try_self_hosted_open_video(
            model_id=model_id,
            prompt=prompt,
            width=width,
            height=height,
            duration_seconds=duration_seconds,
            out_mp4=out_mp4,
            reference_image=reference_image,
        )
    if not provider and runware_key:
        provider = _try_runware_video_generation(
            model_id=model_id,
            prompt=prompt,
            width=width,
            height=height,
            duration_seconds=duration_seconds,
            out_mp4=out_mp4,
            api_key=runware_key,
        )
    if not provider:
        fal_key = os.getenv("FAL_KEY", "").strip()
        provider = _try_fal_video_generation(
            model_id=model_id,
            prompt=prompt,
            resolution=resolution,
            aspect_ratio=aspect_ratio,
            duration_seconds=duration_seconds,
            out_mp4=out_mp4,
            fal_key=fal_key,
        )
    if not provider:
        _render_sandbox_video(
            model_id=model_id,
            prompt=prompt,
            width=width,
            height=height,
            duration_seconds=duration_seconds,
            out_mp4=out_mp4,
            reference_image=reference_image,
            ffmpeg_threads=config.ffmpeg_threads,
        )
        provider = f"sandbox-{model_id}"

    subprocess.run(
        [ffmpeg_bin, "-y", "-ss", "0.5", "-i", str(out_mp4), "-vframes", "1", "-q:v", "3", str(thumb_jpg)],
        capture_output=True,
        check=True,
    )
    return GeneratedMediaResult(
        output_path=out_mp4,
        thumbnail_path=thumb_jpg,
        provider_used=provider,
        width=width,
        height=height,
    )


def synthesize_voiceover_wav(
    script_text: str,
    voice_preset: str,
    out_wav: Path,
    target_duration_sec: int,
) -> Path:
    """
    AI Voiceover synthesizer:
    1. ElevenLabs API if ELEVENLABS_API_KEY is configured
    2. macOS native `say` voice if running on macOS locally
    3. Clean rhythmic FFmpeg narration audio fallback on headless Linux
    """
    ffmpeg_bin, _ = resolve_ffmpeg_binaries()
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    eleven_key = os.getenv("ELEVENLABS_API_KEY", "").strip()

    voice_ids = {
        "hype_male": "pNInz6obpgDQGcFmaJgB",
        "story_narrator": "21m00Tcm4TlvDq8ikWAM",
        "calm_female": "EXAVITQu4vr4xnSDxMaL",
        "meme_chaotic": "TxGEqnHWrfWFTfGW9XjX",
    }

    # 1. Open-source Kokoro-82M TTS (Apache 2.0, runs fast on CPU or GPU!)
    try:
        from kokoro import KPipeline  # type: ignore
        import soundfile as sf  # type: ignore

        kokoro_voices = {
            "hype_male": "am_adam",
            "story_narrator": "am_michael",
            "calm_female": "af_heart",
            "meme_chaotic": "am_fenrir",
        }
        pipeline = KPipeline(lang_code="a")
        chunks = [audio for _, _, audio in pipeline(script_text[:1500], voice=kokoro_voices.get(voice_preset, "am_adam"))]
        if chunks:
            full_audio = np.concatenate(chunks)
            raw_wav = out_wav.with_suffix(".kokoro.wav")
            sf.write(str(raw_wav), full_audio, 24000)
            subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(raw_wav), "-ac", "1", "-ar", "48000", str(out_wav)],
                capture_output=True,
                check=True,
            )
            raw_wav.unlink(missing_ok=True)
            return out_wav
    except Exception:
        pass

    if eleven_key:
        try:
            vid = voice_ids.get(voice_preset, voice_ids["hype_male"])
            resp = httpx.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{vid}",
                headers={"xi-api-key": eleven_key, "Content-Type": "application/json"},
                json={"text": script_text[:1500], "model_id": "eleven_turbo_v2_5"},
                timeout=45.0,
            )
            if resp.status_code == 200:
                mp3_tmp = out_wav.with_suffix(".mp3")
                mp3_tmp.write_bytes(resp.content)
                subprocess.run(
                    [ffmpeg_bin, "-y", "-i", str(mp3_tmp), "-ac", "1", "-ar", "48000", str(out_wav)],
                    capture_output=True,
                    check=True,
                )
                return out_wav
        except Exception:
            pass

    if shutil.which("say"):
        try:
            aiff_tmp = out_wav.with_suffix(".aiff")
            subprocess.run(["say", "-o", str(aiff_tmp), script_text[:800]], capture_output=True, check=True, timeout=30)
            subprocess.run(
                [ffmpeg_bin, "-y", "-i", str(aiff_tmp), "-ac", "1", "-ar", "48000", str(out_wav)],
                capture_output=True,
                check=True,
            )
            aiff_tmp.unlink(missing_ok=True)
            return out_wav
        except Exception:
            pass

    # Headless Linux fallback: warm ambient background beat so MP4 always has valid audio
    subprocess.run(
        [
            ffmpeg_bin, "-y",
            "-f", "lavfi",
            "-i", f"aevalsrc='0.18*sin(2*PI*196*t)*(0.5+0.5*sin(2*PI*2.2*t))':s=48000:d={target_duration_sec}",
            str(out_wav),
        ],
        capture_output=True,
        check=True,
    )
    return out_wav
