import path from "node:path";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, clips, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl, saveUploadedBuffer } from "@/lib/storage";

const ALLOWED_IMG_EXT = new Set([".png", ".webp", ".jpg", ".jpeg"]);

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!rows[0]) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No image file provided." }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase() || ".png";
    if (!ALLOWED_IMG_EXT.has(ext)) {
      return NextResponse.json(
        { error: "Upload a PNG, WebP, or JPG watermark image." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const key = `clips/${auth.workspace.id}/${id}_wm_${Date.now()}${ext}`;
    const contentType =
      file.type || (ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg");

    await saveUploadedBuffer(key, buffer, contentType);
    return NextResponse.json({
      key,
      url: getMediaPublicUrl(key),
    });
  } catch (err) {
    console.error("[api/clips/overlay-asset POST]", err);
    return NextResponse.json({ error: "Failed to upload watermark." }, { status: 500 });
  }
}
