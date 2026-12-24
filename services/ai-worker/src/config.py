from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

# Load workspace root .env if present (safe inside shallow container mounts like /app/src)
_PARENTS = Path(__file__).resolve().parents
ROOT_DIR = _PARENTS[3] if len(_PARENTS) > 3 else _PARENTS[-1]
load_dotenv(ROOT_DIR / ".env")
load_dotenv(ROOT_DIR / ".env.local")


@dataclass(frozen=True)
class WorkerConfig:
    database_url: str
    redis_url: str
    storage_backend: str
    local_storage_dir: Path
    s3_endpoint: str
    s3_region: str
    s3_bucket: str
    s3_access_key_id: str
    s3_secret_access_key: str
    asr_provider: str
    deepgram_api_key: str
    whisper_model: str
    llm_provider: str
    gemini_api_key: str
    gemini_model: str
    vision_provider: str
    ffmpeg_threads: int
    max_ingest_height: int
    work_dir: Path


def load_config() -> WorkerConfig:
    raw_storage_dir = os.getenv("LOCAL_STORAGE_DIR", "./.data/storage")
    storage_path = Path(raw_storage_dir)
    if not storage_path.is_absolute():
        storage_path = (ROOT_DIR / storage_path).resolve()

    work_dir = (ROOT_DIR / ".data" / "worker-tmp").resolve()
    work_dir.mkdir(parents=True, exist_ok=True)
    storage_path.mkdir(parents=True, exist_ok=True)

    return WorkerConfig(
        database_url=os.getenv(
            "DATABASE_URL",
            "postgresql://postgres:postgres@localhost:5432/clipper_ai",
        ),
        redis_url=os.getenv("REDIS_URL", "").strip(),
        storage_backend=os.getenv("STORAGE_BACKEND", "local").strip().lower(),
        local_storage_dir=storage_path,
        s3_endpoint=os.getenv("S3_ENDPOINT", "http://localhost:9000"),
        s3_region=os.getenv("S3_REGION", "auto"),
        s3_bucket=os.getenv("S3_BUCKET", "clipper-ai"),
        s3_access_key_id=os.getenv("S3_ACCESS_KEY_ID", "minioadmin"),
        s3_secret_access_key=os.getenv("S3_SECRET_ACCESS_KEY", "minioadmin"),
        asr_provider=os.getenv("ASR_PROVIDER", "auto").strip().lower(),
        deepgram_api_key=os.getenv("DEEPGRAM_API_KEY", "").strip(),
        whisper_model=os.getenv("WHISPER_MODEL", "large-v3-turbo").strip(),
        llm_provider=os.getenv("LLM_PROVIDER", "auto").strip().lower(),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
        vision_provider=os.getenv("VISION_PROVIDER", "auto").strip().lower(),
        ffmpeg_threads=max(0, int(os.getenv("FFMPEG_THREADS", "0").strip() or "0")),
        max_ingest_height=max(480, int(os.getenv("MAX_INGEST_HEIGHT", "1080").strip() or "1080")),
        work_dir=work_dir,
    )
