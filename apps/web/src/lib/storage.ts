import fs from "node:fs/promises";
import path from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const WORKSPACE_ROOT = path.resolve(process.cwd(), "../..");

export function getStorageBackend(): "local" | "s3" {
  return (process.env.STORAGE_BACKEND ?? "local").toLowerCase() === "s3" ? "s3" : "local";
}

export function getLocalStorageRoot(): string {
  const raw = process.env.LOCAL_STORAGE_DIR ?? "./.data/storage";
  return path.isAbsolute(raw) ? raw : path.resolve(WORKSPACE_ROOT, raw);
}

export function resolveLocalMediaPath(key: string): string {
  const root = getLocalStorageRoot();
  const clean = key.replace(/^\/+/, "");
  const full = path.resolve(root, clean);
  if (!full.startsWith(root)) {
    throw new Error("Invalid storage path");
  }
  return full;
}

export function getMediaPublicUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  if (getStorageBackend() === "s3" && process.env.S3_PUBLIC_BASE_URL) {
    return `${process.env.S3_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key.replace(/^\/+/, "")}`;
  }
  const encoded = key
    .replace(/^\/+/, "")
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `/api/media/${encoded}`;
}

export async function saveUploadedBuffer(
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  if (getStorageBackend() === "s3") {
    const s3 = new S3Client({
      region: process.env.S3_REGION ?? "auto",
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
    await s3.send(
      new PutObjectCommand({
        Bucket: process.env.S3_BUCKET ?? "clipper-ai",
        Key: key,
        Body: buffer,
        ContentType: contentType,
      })
    );
    return key;
  }

  const dest = resolveLocalMediaPath(key);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, buffer);
  return key;
}
