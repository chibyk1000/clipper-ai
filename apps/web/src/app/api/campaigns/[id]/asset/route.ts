import path from "node:path";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, campaigns } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import {
  deleteStoredObjects,
  getMediaPublicUrl,
  saveUploadedBuffer,
} from "@/lib/storage";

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
  const [existing] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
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
        { error: "Upload a PNG, WebP, or JPG logo/watermark image." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const key = `campaigns/${auth.workspace.id}/${id}_watermark_${Date.now()}${ext}`;
    const contentType =
      file.type || (ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg");

    await saveUploadedBuffer(key, buffer, contentType);

    const oldKeys = [existing.generatedImageR2Key, existing.generatedThumbR2Key].filter(
      (k) => k && k !== key
    );

    const [updated] = await db
      .update(campaigns)
      .set({
        status: "ready",
        generatedImageR2Key: key,
        generatedThumbR2Key: key,
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(campaigns.id, id))
      .returning();

    if (oldKeys.length > 0) {
      await deleteStoredObjects(oldKeys);
    }

    return NextResponse.json({
      campaign: {
        ...updated,
        generatedImageUrl: getMediaPublicUrl(updated.generatedImageR2Key),
        generatedThumbUrl: getMediaPublicUrl(updated.generatedThumbR2Key),
      },
    });
  } catch (err) {
    console.error("[api/campaigns/asset POST]", err);
    return NextResponse.json({ error: "Failed to upload watermark image." }, { status: 500 });
  }
}
