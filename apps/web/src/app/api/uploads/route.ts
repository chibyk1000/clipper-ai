import crypto from "node:crypto";
import path from "node:path";
import { NextResponse } from "next/server";
import { getAuthContext } from "@/lib/auth";
import { saveUploadedBuffer } from "@/lib/storage";

const ALLOWED_EXT = new Set([".mp4", ".mov", ".mkv", ".webm", ".m4v"]);

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const kind = String(formData.get("kind") ?? "source");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No video file provided." }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase() || ".mp4";
    if (!ALLOWED_EXT.has(ext)) {
      return NextResponse.json(
        { error: "Unsupported format. Upload MP4, MOV, MKV, or WEBM." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const prefix = kind === "meme" ? `memes/custom/${auth.workspace.id}` : `uploads/${auth.workspace.id}`;
    const key = `${prefix}/${Date.now()}-${crypto.randomBytes(4).toString("hex")}${ext}`;

    await saveUploadedBuffer(key, buffer, file.type || "video/mp4");

    return NextResponse.json({
      key,
      fileName: file.name,
      sizeBytes: buffer.length,
    });
  } catch (err) {
    console.error("[api/uploads]", err);
    return NextResponse.json({ error: "Upload failed." }, { status: 500 });
  }
}
