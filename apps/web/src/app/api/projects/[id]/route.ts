import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  projects,
  clips,
  clipMemeInserts,
  memeAssets,
  hypeEvents,
} from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl, deleteStoredObjects } from "@/lib/storage";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const clipRows = await db
    .select()
    .from(clips)
    .where(eq(clips.projectId, project.id))
    .orderBy(desc(clips.catchScore));

  const insertsRows = await db
    .select({
      id: clipMemeInserts.id,
      clipId: clipMemeInserts.clipId,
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
    .innerJoin(clips, eq(clipMemeInserts.clipId, clips.id))
    .where(eq(clips.projectId, project.id));

  const hypeRows = await db
    .select()
    .from(hypeEvents)
    .where(eq(hypeEvents.projectId, project.id));

  const insertsByClip = new Map<string, typeof insertsRows>();
  for (const row of insertsRows) {
    const arr = insertsByClip.get(row.clipId) ?? [];
    arr.push(row);
    insertsByClip.set(row.clipId, arr);
  }

  return NextResponse.json({
    project,
    hypeEvents: hypeRows,
    clips: clipRows.map((c) => ({
      ...c,
      videoUrl: getMediaPublicUrl(c.videoR2Key),
      thumbnailUrl: getMediaPublicUrl(c.thumbnailR2Key),
      transcriptPreview: (c.editedWords ?? [])
        .map((w) => w.text)
        .join(" ")
        .trim()
        .slice(0, 320),
      memeInserts: (insertsByClip.get(c.id) ?? []).map((ins) => ({
        ...ins,
        memeVideoUrl: getMediaPublicUrl(ins.memeVideoKey),
      })),
    })),
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!project) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  const clipRows = await db
    .select({
      videoR2Key: clips.videoR2Key,
      thumbnailR2Key: clips.thumbnailR2Key,
    })
    .from(clips)
    .where(eq(clips.projectId, project.id));

  await db
    .delete(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)));

  await deleteStoredObjects([
    project.sourceR2Key,
    project.transcriptR2Key,
    ...clipRows.flatMap((c) => [c.videoR2Key, c.thumbnailR2Key]),
  ]);

  return NextResponse.json({ ok: true });
}
