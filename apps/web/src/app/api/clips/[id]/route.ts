import { NextResponse } from "next/server";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db, clips, projects, clipMemeInserts, memeAssets } from "@clipper/db";
import { UpdateClipSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { enqueueClipRerender } from "@/lib/queue";
import { getMediaPublicUrl, deleteStoredObjects } from "@/lib/storage";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  const row = rows[0];
  if (!row) return NextResponse.json({ error: "Clip not found" }, { status: 404 });

  const insertsRows = await db
    .select({
      id: clipMemeInserts.id,
      memeAssetId: clipMemeInserts.memeAssetId,
      triggerMs: clipMemeInserts.triggerMs,
      durationMs: clipMemeInserts.durationMs,
      insertMode: clipMemeInserts.insertMode,
      audioMixMode: clipMemeInserts.audioMixMode,
      positionBox: clipMemeInserts.positionBox,
      aiRationale: clipMemeInserts.aiRationale,
      memeTitle: memeAssets.title,
      memeCategory: memeAssets.category,
      memeVideoKey: memeAssets.videoR2Key,
    })
    .from(clipMemeInserts)
    .innerJoin(memeAssets, eq(clipMemeInserts.memeAssetId, memeAssets.id))
    .where(eq(clipMemeInserts.clipId, id));

  const availableMemes = await db
    .select()
    .from(memeAssets)
    .where(or(isNull(memeAssets.workspaceId), eq(memeAssets.workspaceId, auth.workspace.id)))
    .orderBy(desc(memeAssets.createdAt));

  return NextResponse.json({
    clip: {
      ...row.clip,
      videoUrl: getMediaPublicUrl(row.clip.videoR2Key),
      thumbnailUrl: getMediaPublicUrl(row.clip.thumbnailR2Key),
      sourceFrameUrl: `/api/clips/${row.clip.id}/frame`,
      projectId: row.project.id,
      projectTitle: row.project.title,
      projectDurationMs: (row.project.durationSeconds ?? 60) * 1000,
      memeInserts: insertsRows.map((ins) => ({
        ...ins,
        memeVideoUrl: getMediaPublicUrl(ins.memeVideoKey),
      })),
    },
    availableMemes: availableMemes.map((m) => ({
      id: m.id,
      title: m.title,
      category: m.category,
      insertMode: m.insertMode,
      durationMs: m.durationMs,
      videoUrl: getMediaPublicUrl(m.videoR2Key),
    })),
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json();
  const parsed = UpdateClipSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid clip update" },
      { status: 400 }
    );
  }

  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (parsed.data.title !== undefined) updates.title = parsed.data.title;
  if (parsed.data.startMs !== undefined) updates.startMs = parsed.data.startMs;
  if (parsed.data.endMs !== undefined) updates.endMs = parsed.data.endMs;
  if (parsed.data.layoutMode !== undefined) updates.layoutMode = parsed.data.layoutMode;
  if (parsed.data.memeIntensity !== undefined) updates.memeIntensity = parsed.data.memeIntensity;
  if (parsed.data.facecamBox !== undefined) updates.facecamBox = parsed.data.facecamBox;
  if (parsed.data.editedWords !== undefined) updates.editedWords = parsed.data.editedWords;
  if (parsed.data.captionPreset !== undefined || parsed.data.overlayConfig !== undefined) {
    const prevStyle = (row.clip.captionStyle ?? { presetId: "streamer_neon" }) as Record<
      string,
      unknown
    >;
    updates.captionStyle = {
      ...prevStyle,
      presetId: parsed.data.captionPreset ?? String(prevStyle.presetId || "streamer_neon"),
      ...(parsed.data.overlayConfig !== undefined
        ? { overlayConfig: parsed.data.overlayConfig }
        : {}),
    };
  }
  if (parsed.data.triggerRerender) {
    updates.renderStatus = "rendering";
  }

  await db.update(clips).set(updates).where(eq(clips.id, id));

  if (parsed.data.memeInserts !== undefined) {
    await db.delete(clipMemeInserts).where(eq(clipMemeInserts.clipId, id));
    if (parsed.data.memeInserts.length > 0) {
      await db.insert(clipMemeInserts).values(
        parsed.data.memeInserts.map((ins) => ({
          clipId: id,
          memeAssetId: ins.memeAssetId,
          triggerMs: ins.triggerMs,
          durationMs: ins.durationMs,
          insertMode: ins.insertMode,
          audioMixMode: ins.audioMixMode,
          positionBox: ins.positionBox ?? null,
          aiRationale: ins.aiRationale ?? "Edited in Clip Studio",
        }))
      );
    }
  }

  if (parsed.data.triggerRerender) {
    await enqueueClipRerender(row.project.id, id);
  }

  return NextResponse.json({ ok: true, rerendering: parsed.data.triggerRerender });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  await db.delete(clips).where(eq(clips.id, id));
  await deleteStoredObjects([row.clip.videoR2Key, row.clip.thumbnailR2Key]);

  return NextResponse.json({ ok: true });
}
