"""
100% Open-Source Serverless NVIDIA L4 GPU Worker for Clipper AI (Modal.com)
---------------------------------------------------------------------------
Scales to ZERO ($0.00/hr idle) and boots a 24 GB NVIDIA L4 GPU in seconds with
persistent Hugging Face weights cached on a Modal Volume:
- FLUX.1 [schnell] (Apache 2.0) — 4-step image generation (~4s)
- Wan 2.2 TI2V-5B (Apache 2.0) — open-weights Text/Image-to-Video (~30s)
- LTX-Video (Open Weights) — ultra-fast video generation (~20s)
- Kokoro-82M (Apache 2.0) — open-source neural voiceovers (Faceless Shorts)
- WhisperX / faster-whisper large-v3-turbo (MIT) — word-level transcription
- YOLO11 + FFmpeg — active-speaker & facecam reframing + meme compositing

One-time setup & deploy:
  1. pip install modal && modal setup
  2. modal secret create clipper-ai-env DATABASE_URL=... STORAGE_BACKEND=s3 S3_ENDPOINT=... S3_BUCKET=clipper-ai S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=... MODAL_WEBHOOK_SECRET=...
  3. modal run services/ai-worker/modal_app.py::download_models   # pre-warms HF weights into Volume once!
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

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install(
        "ffmpeg",
        "libass9",
        "fonts-dejavu-core",
        "libgl1",
        "libglib2.0-0",
        "espeak-ng",
        "libsndfile1",
    )
    .pip_install(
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
        "faster-whisper>=1.1.0",
        "ultralytics>=8.3.0",
        "psycopg[binary]>=3.2.3",
        "httpx>=0.28.1",
        "numpy>=1.26.4",
        "opencv-python-headless>=4.10.0.84",
        "yt-dlp>=2024.12.13",
        "boto3>=1.35.90",
        "python-dotenv>=1.0.1",
        "fastapi>=0.115.0",
    )
    .env({"HF_HOME": HF_CACHE_DIR, "HF_HUB_ENABLE_HF_TRANSFER": "1"})
    .add_local_dir(SRC_DIR, remote_path="/app/src")
)

ENV_SECRET = modal.Secret.from_name("clipper-ai-env")


@app.function(
    image=image,
    timeout=1800,
    volumes={HF_CACHE_DIR: hf_volume},
)
def download_models(include_video: bool = True) -> dict:
    """One-time pre-warm job: downloads Apache 2.0 / Open-Weights checkpoints into the Modal Volume."""
    from huggingface_hub import snapshot_download

    repos = [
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
    image=image,
    gpu="L4",  # 24 GB VRAM — runs FLUX.1 schnell, Wan 2.2 5B, LTX-Video, Kokoro, WhisperX & YOLO11
    timeout=900,
    secrets=[ENV_SECRET],
    volumes={HF_CACHE_DIR: hf_volume},
)
def run_gpu_job(job_type: str, target_id: str) -> dict:
    import sys

    sys.path.insert(0, "/app")
    os.environ["HF_HOME"] = HF_CACHE_DIR
    os.environ.setdefault("ASR_PROVIDER", "whisperx")
    os.environ.setdefault("VISION_PROVIDER", "yolo")

    from src.config import load_config
    from src.pipeline.orchestrator import process_project, rerender_single_clip
    from src.pipeline.faceless import process_ai_generation, process_faceless_short

    config = load_config()
    if job_type == "process_project":
        process_project(target_id, config)
    elif job_type == "rerender_clip":
        rerender_single_clip(target_id, config)
    elif job_type == "ai_generation":
        process_ai_generation(target_id, config)
    elif job_type == "faceless_short":
        process_faceless_short(target_id, config)
    else:
        raise ValueError(f"Unknown job_type: {job_type}")

    return {"ok": True, "jobType": job_type, "targetId": target_id}


@app.function(image=image, secrets=[ENV_SECRET])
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

    run_gpu_job.spawn(job_type, target_id)
    return {"accepted": True, "jobType": job_type, "targetId": target_id}
