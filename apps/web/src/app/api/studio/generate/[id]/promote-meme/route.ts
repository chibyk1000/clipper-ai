import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, aiGenerations, memeAssets } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { embedMemeIntent } from "@/lib/embeddings";

/** Promotes any generated Seedance 2.5 / Kling 4.0 / Wan 3 AI video directly into the AI Meme Library! */
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [gen] = await db
    .select()
    .from(aiGenerations)
    .where(and(eq(aiGenerations.id, id), eq(aiGenerations.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!gen || gen.kind !== "video" || !gen.outputR2Key) {
    return NextResponse.json({ error: "Completed AI video generation not found" }, { status: 404 });
  }

  const title = `AI (${gen.modelId}) · ${gen.prompt.slice(0, 38)}`;
  const slug = `ai-${gen.modelId}-${crypto.randomBytes(4).toString("hex")}`;
  const tags = [gen.modelId, "ai-generated", "cutaway", "viral"];
  const embedding = embedMemeIntent(`hype shock ${gen.prompt} ${tags.join(" ")}`);

  const [meme] = await db
    .insert(memeAssets)
    .values({
      workspaceId: auth.workspace.id,
      slug,
      title,
      category: "hype",
      insertMode: "cutaway_full",
      durationMs: Math.min(3500, (gen.durationSeconds ?? 3) * 1000),
      videoR2Key: gen.outputR2Key,
      thumbnailR2Key: gen.thumbnailR2Key,
      tags,
      intentEmbedding: embedding,
    })
    .returning();

  return NextResponse.json({ meme }, { status: 201 });
}
