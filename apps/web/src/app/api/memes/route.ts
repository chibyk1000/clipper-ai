import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { desc, eq, isNull, or } from "drizzle-orm";
import { z } from "zod";
import { db, memeAssets } from "@clipper/db";
import { MemeCategorySchema, MemeInsertModeSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { embedMemeIntent } from "@/lib/embeddings";
import { getMediaPublicUrl } from "@/lib/storage";

const CreateMemeBody = z.object({
  title: z.string().min(2).max(100),
  category: MemeCategorySchema,
  insertMode: MemeInsertModeSchema.default("cutaway_full"),
  chromaKeyHex: z.string().max(12).optional(),
  durationMs: z.number().int().min(500).max(6000).default(1800),
  videoR2Key: z.string().min(1),
  tags: z.array(z.string().min(1).max(32)).default([]),
});

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select()
    .from(memeAssets)
    .where(or(isNull(memeAssets.workspaceId), eq(memeAssets.workspaceId, auth.workspace.id)))
    .orderBy(desc(memeAssets.createdAt));

  return NextResponse.json({
    memes: rows.map((m) => ({
      ...m,
      videoUrl: getMediaPublicUrl(m.videoR2Key),
      thumbnailUrl: getMediaPublicUrl(m.thumbnailR2Key),
      isCustom: Boolean(m.workspaceId),
    })),
  });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateMemeBody.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid meme payload" }, { status: 400 });
  }

  const slugBase = parsed.data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
  const slug = `${slugBase}-${crypto.randomBytes(3).toString("hex")}`;
  const embedding = embedMemeIntent(
    `${parsed.data.category} ${parsed.data.title} ${parsed.data.tags.join(" ")}`
  );

  const [created] = await db
    .insert(memeAssets)
    .values({
      workspaceId: auth.workspace.id,
      slug,
      title: parsed.data.title,
      category: parsed.data.category,
      insertMode: parsed.data.insertMode,
      chromaKeyHex: parsed.data.insertMode === "greenscreen_chroma" ? parsed.data.chromaKeyHex ?? "00FF00" : null,
      durationMs: parsed.data.durationMs,
      videoR2Key: parsed.data.videoR2Key,
      tags: parsed.data.tags,
      intentEmbedding: embedding,
    })
    .returning();

  return NextResponse.json(
    {
      meme: {
        ...created,
        videoUrl: getMediaPublicUrl(created.videoR2Key),
        thumbnailUrl: getMediaPublicUrl(created.thumbnailR2Key),
        isCustom: true,
      },
    },
    { status: 201 }
  );
}
