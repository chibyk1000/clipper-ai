import fs from "node:fs/promises";
import path from "node:path";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";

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

function cleanS3Endpoint(rawEndpoint: string | undefined, bucket: string): string | undefined {
  if (!rawEndpoint) return undefined;
  try {
    const u = new URL(rawEndpoint.trim());
    if (u.pathname.replace(/\/+$/, "") === `/${bucket}`) {
      return u.origin;
    }
    return rawEndpoint.trim().replace(/\/+$/, "");
  } catch {
    return rawEndpoint;
  }
}

export async function saveUploadedBuffer(
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  if (getStorageBackend() === "s3") {
    const bucket = process.env.S3_BUCKET ?? "clipper-ai";
    const s3 = new S3Client({
      region: process.env.S3_REGION ?? "auto",
      endpoint: cleanS3Endpoint(process.env.S3_ENDPOINT, bucket),
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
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

export async function deleteStoredObjects(
  keys: Array<string | null | undefined>
): Promise<void> {
  const uniqueKeys = Array.from(
    new Set(
      keys
        .map((k) => k?.trim())
        .filter((k): k is string => Boolean(k))
    )
  );
  if (uniqueKeys.length === 0) return;

  if (getStorageBackend() === "s3") {
    const bucket = process.env.S3_BUCKET ?? "clipper-ai";
    const s3 = new S3Client({
      region: process.env.S3_REGION ?? "auto",
      endpoint: cleanS3Endpoint(process.env.S3_ENDPOINT, bucket),
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
    await Promise.allSettled(
      uniqueKeys.map((key) =>
        s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
      )
    );
    return;
  }

  await Promise.allSettled(
    uniqueKeys.map(async (key) => {
      try {
        await fs.unlink(resolveLocalMediaPath(key));
      } catch {
        // ignore missing local files
      }
    })
  );
}

export async function readStoredJson<T = unknown>(
  key: string | null | undefined
): Promise<T | null> {
  if (!key) return null;
  try {
    if (getStorageBackend() === "s3") {
      const bucket = process.env.S3_BUCKET ?? "clipper-ai";
      const s3 = new S3Client({
        region: process.env.S3_REGION ?? "auto",
        endpoint: cleanS3Endpoint(process.env.S3_ENDPOINT, bucket),
        forcePathStyle: true,
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
        },
      });
      const out = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const raw = await out.Body?.transformToString("utf-8");
      return raw ? (JSON.parse(raw) as T) : null;
    }

    const fullPath = resolveLocalMediaPath(key);
    const raw = await fs.readFile(fullPath, "utf-8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
