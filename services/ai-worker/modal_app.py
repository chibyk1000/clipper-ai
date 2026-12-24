"""
100% Open-Source + Runware Serverless Worker for Clipper AI (Modal.com)
-----------------------------------------------------------------------
Scales to ZERO ($0.00/hr idle) with two smart execution tiers:
1. run_cpu_job (4 vCPU, 8 GB RAM — instant ~2s boot, ZERO GPU wait):
   - Kick/Twitch/YouTube/Rumble VOD clipping, Whisper/Audio Hype, Meme Director, FFmpeg renders
   - Runware API generations (Nano Banana, Seedance 2.5, Kling 4.0, Wan 3)
2. run_gpu_job (24 GB+ GPU with fallback ["L4", "A10G", "L40S"] — never stalls on a single GPU pool):
   - Self-hosted FLUX.1 [schnell] (Apache 2.0)
   - Self-hosted Wan 2.2 TI2V-5B (Apache 2.0)
   - Self-hosted LTX-Video (Open Weights)
   - Self-hosted Kokoro-82M (Apache 2.0)

One-time setup & deploy:
  1. pip install modal && modal setup
  2. modal secret create clipper-ai-env DATABASE_URL=... STORAGE_BACKEND=s3 S3_ENDPOINT=... S3_BUCKET=clipper-ai S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... MODAL_WEBHOOK_SECRET=...
  3. modal run services/ai-worker/modal_app.py::download_models
  4. modal deploy services/ai-worker/modal_app.py
"""

from __future__ import annotations

import os
from pathlib import Path
import modal

app = modal.App("clipper-ai-opensource-gpu")

SRC_DIR = str(Path(__file__).resolve().parent / "src")
HF_CACHE_DIR = "/cache/huggingface"
hf_volume = modal.Volume.from_name("clipper-hf-cache", create_if_missing=True)

# Base lightweight image (without local files yet so gpu_image can extend it cleanly)
base_cpu_image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "ffmpeg",
        "libass9",
        "fonts-dejavu-core",
        "libgl1",
        "libglib2.0-0",
        "espeak-ng",
        "libsndfile1",
        "curl",
        "unzip",
        "nodejs",
    )
    .run_commands("curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh")
    .pip_install(
        "faster-whisper>=1.1.0",
        "psycopg[binary]>=3.2.3",
        "httpx>=0.28.1",
        "numpy>=1.26.4",
        "opencv-python-headless>=4.10.0.84",
        "yt-dlp[default]>=2025.11.12",
        "yt-dlp-ejs",
        "boto3>=1.35.90",
        "python-dotenv>=1.0.1",
        "fastapi>=0.115.0",
    )
    .env({"HF_HOME": HF_CACHE_DIR, "WORKER_TMP_DIR": "/tmp/clipper-worker"})
)

# Fast-boot CPU image for VOD clipping, FFmpeg, Whisper/Audio Hype, Meme Director & Runware API
cpu_image = base_cpu_image.add_local_dir(SRC_DIR, remote_path="/app/src")

# Full CUDA GPU image for self-hosted FLUX.1 [schnell], Wan 2.2 (5B), LTX-Video & Kokoro-82M
gpu_image = (
    base_cpu_image.pip_install(
        "torch>=2.5.0",
        "diffusers>=0.33.0",
        "transformers>=4.49.0",
        "accelerate>=1.3.0",
        "sentencepiece>=0.2.0",
        "protobuf>=5.29.0",
        "ftfy>=6.2.0",
        "hf-transfer>=0.1.9",
        "imageio[ffmpeg]>=2.36.0",
        "kokoro>=0.9.2",
        "soundfile>=0.13.0",
        "ultralytics>=8.3.0",
    )
    .env({"HF_HOME": HF_CACHE_DIR, "HF_HUB_ENABLE_HF_TRANSFER": "1"})
    .add_local_dir(SRC_DIR, remote_path="/app/src")
)

ENV_SECRET = modal.Secret.from_name("clipper-ai-env")


def _execute_worker_job(job_type: str, target_id: str, use_gpu_defaults: bool = False) -> dict:
    import sys

    sys.path.insert(0, "/app")
    os.environ["HF_HOME"] = HF_CACHE_DIR
    if use_gpu_defaults:
        os.environ.setdefault("ASR_PROVIDER", "whisperx")
        os.environ.setdefault("VISION_PROVIDER", "yolo")
    else:
        os.environ.setdefault("ASR_PROVIDER", "auto")
        os.environ.setdefault("VISION_PROVIDER", "opencv")

    from src.config import load_config
    from src.pipeline.orchestrator import process_project, rerender_single_clip
    from src.pipeline.faceless import (
        process_ai_generation,
        process_campaign_draft,
        process_campaign_image,
        process_faceless_short,
    )

    config = load_config()
    if job_type == "process_project":
        process_project(target_id, config)
    elif job_type == "rerender_clip":
        rerender_single_clip(target_id, config)
    elif job_type == "ai_generation":
        process_ai_generation(target_id, config)
    elif job_type == "faceless_short":
        process_faceless_short(target_id, config)
    elif job_type == "campaign_image":
        process_campaign_image(target_id, config)
    elif job_type == "draft_campaign":
        process_campaign_draft(target_id, config, generate_image=False)
    elif job_type == "draft_campaign_with_image":
        process_campaign_draft(target_id, config, generate_image=True)
    else:
        raise ValueError(f"Unknown job_type: {job_type}")

    return {"ok": True, "jobType": job_type, "targetId": target_id}


@app.function(
    image=gpu_image,
    timeout=1800,
    volumes={HF_CACHE_DIR: hf_volume},
)
def download_models(include_video: bool = True) -> dict:
    """One-time pre-warm job: downloads Apache 2.0 / Open-Weights checkpoints into the Modal Volume."""
    from huggingface_hub import snapshot_download

    repos = [
        "deepseek-ai/DeepSeek-R1-Distill-Qwen-7B",
        "black-forest-labs/FLUX.1-schnell",
        "Systran/faster-whisper-large-v3",
        "hexgrad/Kokoro-82M",
    ]
    if include_video:
        repos.extend(
            [
                "Lightricks/LTX-Video",
                "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
            ]
        )

    downloaded = []
    for repo in repos:
        print(f"[download_models] Caching {repo} -> {HF_CACHE_DIR} ...")
        snapshot_download(repo_id=repo, cache_dir=HF_CACHE_DIR)
        downloaded.append(repo)

    hf_volume.commit()
    print("[download_models] All open-source weights cached in Modal Volume!")
    return {"cached": downloaded}


@app.function(
    image=cpu_image,
    cpu=4.0,
    memory=8192,
    timeout=900,
    secrets=[ENV_SECRET],
    volumes={HF_CACHE_DIR: hf_volume},
)
def run_cpu_job(job_type: str, target_id: str) -> dict:
    """Instant-boot 4-vCPU container for VOD clipping, re-renders, and Runware API jobs."""
    return _execute_worker_job(job_type, target_id, use_gpu_defaults=False)


@app.function(
    image=gpu_image,
    gpu=["L4", "A10G", "L40S"],  # Multi-GPU fallback: grabs whichever 24GB+ GPU is free immediately
    timeout=900,
    secrets=[ENV_SECRET],
    volumes={HF_CACHE_DIR: hf_volume},
)
def run_gpu_job(job_type: str, target_id: str) -> dict:
    """24GB+ CUDA GPU container for self-hosted FLUX.1, Wan 2.2, LTX-Video & Kokoro-82M."""
    return _execute_worker_job(job_type, target_id, use_gpu_defaults=True)


@app.function(image=cpu_image, secrets=[ENV_SECRET])
@modal.fastapi_endpoint(method="POST")
def dispatch(payload: dict) -> dict:
    from fastapi import HTTPException

    expected = os.getenv("MODAL_WEBHOOK_SECRET", "").strip()
    if expected and payload.get("secret") != expected:
        raise HTTPException(status_code=401, detail="Unauthorized")

    job_type = str(payload.get("jobType") or "process_project")
    target_id = str(payload.get("targetId") or "")
    if not target_id:
        raise HTTPException(status_code=400, detail="Missing targetId")

    # Route VOD clipping & re-renders to instant-boot CPU.
    # Route open-source DeepSeek campaign drafting ALWAYS to GPU (24GB+ L4/A10G/L40S).
    has_cloud_gen = bool(
        os.getenv("RUNWARE_API_KEY", "").strip() or os.getenv("GEMINI_API_KEY", "").strip()
    )
    if job_type in ("draft_campaign", "draft_campaign_with_image"):
        use_cpu = False
    else:
        use_cpu = job_type in ("process_project", "rerender_clip") or (
            has_cloud_gen and os.getenv("FORCE_GPU_GENERATION") != "true"
        )
    if use_cpu:
        run_cpu_job.spawn(job_type, target_id)
        tier = "cpu-instant"
    else:
        run_gpu_job.spawn(job_type, target_id)
        tier = "gpu-fallback"

    return {"accepted": True, "jobType": job_type, "targetId": target_id, "tier": tier}
