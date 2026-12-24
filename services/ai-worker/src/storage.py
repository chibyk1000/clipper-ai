from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from .config import WorkerConfig


def _clean_s3_endpoint(raw_endpoint: str, bucket: str) -> str:
    """Strip accidental trailing /<bucket> suffix copied from Cloudflare R2 token page."""
    if not raw_endpoint:
        return raw_endpoint
    parsed = urlparse(raw_endpoint.strip())
    path = parsed.path.rstrip("/")
    if bucket and path == f"/{bucket}":
        return f"{parsed.scheme}://{parsed.netloc}"
    return raw_endpoint.strip().rstrip("/")


class StorageClient:
    """Unified storage client supporting local dev storage and S3 / Cloudflare R2 / MinIO."""

    def __init__(self, config: WorkerConfig) -> None:
        self.config = config
        self.backend = config.storage_backend
        self._s3 = None
        if self.backend == "s3":
            import boto3  # type: ignore

            endpoint_url = _clean_s3_endpoint(config.s3_endpoint, config.s3_bucket)
            self._s3 = boto3.client(
                "s3",
                endpoint_url=endpoint_url,
                region_name=config.s3_region,
                aws_access_key_id=config.s3_access_key_id,
                aws_secret_access_key=config.s3_secret_access_key,
            )

    def _local_path(self, key: str) -> Path:
        clean = key.lstrip("/")
        path = (self.config.local_storage_dir / clean).resolve()
        if not str(path).startswith(str(self.config.local_storage_dir.resolve())):
            raise ValueError(f"Invalid storage key traversal: {key}")
        return path

    def exists(self, key: str) -> bool:
        if self.backend == "local":
            return self._local_path(key).exists()
        assert self._s3 is not None
        try:
            self._s3.head_object(Bucket=self.config.s3_bucket, Key=key)
            return True
        except Exception:
            return False

    def upload_file(self, src_path: Path | str, key: str, content_type: str = "application/octet-stream") -> str:
        src = Path(src_path)
        if self.backend == "local":
            dest = self._local_path(key)
            dest.parent.mkdir(parents=True, exist_ok=True)
            if src.resolve() != dest.resolve():
                shutil.copy2(src, dest)
            return key
        assert self._s3 is not None
        self._s3.upload_file(
            str(src),
            self.config.s3_bucket,
            key,
            ExtraArgs={"ContentType": content_type},
        )
        return key

    def download_file(self, key: str, dest_path: Path | str) -> Path:
        dest = Path(dest_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if self.backend == "local":
            src = self._local_path(key)
            if not src.exists():
                raise FileNotFoundError(f"Storage key not found: {key}")
            if src.resolve() != dest.resolve():
                shutil.copy2(src, dest)
            return dest
        assert self._s3 is not None
        self._s3.download_file(self.config.s3_bucket, key, str(dest))
        return dest

    def upload_json(self, payload: Any, key: str) -> str:
        raw = json.dumps(payload, indent=2).encode("utf-8")
        if self.backend == "local":
            dest = self._local_path(key)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw)
            return key
        assert self._s3 is not None
        self._s3.put_object(
            Bucket=self.config.s3_bucket,
            Key=key,
            Body=raw,
            ContentType="application/json",
        )
        return key

    def download_json(self, key: str) -> Any:
        if self.backend == "local":
            return json.loads(self._local_path(key).read_text("utf-8"))
        assert self._s3 is not None
        obj = self._s3.get_object(Bucket=self.config.s3_bucket, Key=key)
        return json.loads(obj["Body"].read().decode("utf-8"))
