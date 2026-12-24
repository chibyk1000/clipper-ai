import { notFound } from "next/navigation";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import {
  db,
  projects,
  clips,
  clipMemeInserts,
  memeAssets,
  hypeEvents,
} from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { ProjectDetailClient } from "@/components/ProjectDetailClient";
import type { LayoutMode, MemeInsertMode } from "@clipper/shared";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const auth = await getAuthContext();
  if (!auth) return null;

  const { id } = await params;
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!project) notFound();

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
      aiRationale: clipMemeInserts.aiRationale,
      memeTitle: memeAssets.title,
      memeCategory: memeAssets.category,
    })
    .from(clipMemeInserts)
    .innerJoin(memeAssets, eq(clipMemeInserts.memeAssetId, memeAssets.id))
    .innerJoin(clips, eq(clipMemeInserts.clipId, clips.id))
    .where(eq(clips.projectId, project.id));

  const hypeRows = await db
    .select()
    .from(hypeEvents)
    .where(eq(hypeEvents.projectId, project.id));

  const availableMemeRows = await db
    .select()
    .from(memeAssets)
    .where(or(isNull(memeAssets.workspaceId), eq(memeAssets.workspaceId, auth.workspace.id)))
    .orderBy(desc(memeAssets.createdAt));

  const insertsByClip = new Map<string, typeof insertsRows>();
  for (const row of insertsRows) {
    const arr = insertsByClip.get(row.clipId) ?? [];
    arr.push(row);
    insertsByClip.set(row.clipId, arr);
  }

  return (
    <ProjectDetailClient
      projectId={project.id}
      availableMemes={availableMemeRows.map((m) => ({
        id: m.id,
        title: m.title,
        category: m.category,
        insertMode: m.insertMode,
        durationMs: m.durationMs,
      }))}
      initialData={{
        project: {
          id: project.id,
          title: project.title,
          sourceType: project.sourceType,
          sourceUrl: project.sourceUrl,
          durationSeconds: project.durationSeconds,
          status: project.status,
          progress: project.progress,
          stageMessage: project.stageMessage,
          errorMessage: project.errorMessage,
        },
        hypeEvents: hypeRows.map((h) => ({
          id: h.id,
          timestampMs: h.timestampMs,
          audioHypeScore: h.audioHypeScore,
          visualActionScore: h.visualActionScore,
          triggerReason: h.triggerReason,
          promotedToClip: h.promotedToClip,
        })),
        clips: clipRows.map((c) => ({
          id: c.id,
          title: c.title,
          hookSummary: c.hookSummary,
          startMs: c.startMs,
          endMs: c.endMs,
          catchScore: c.catchScore,
          scoreBreakdown: c.scoreBreakdown,
          layoutMode: c.layoutMode as LayoutMode,
          captionStyle: c.captionStyle,
          memeIntensity: c.memeIntensity,
          videoUrl: getMediaPublicUrl(c.videoR2Key),
          thumbnailUrl: getMediaPublicUrl(c.thumbnailR2Key),
          renderStatus: c.renderStatus,
          transcriptPreview: (c.editedWords ?? [])
            .map((w) => w.text)
            .join(" ")
            .trim()
            .slice(0, 320),
          memeInserts: (insertsByClip.get(c.id) ?? []).map((ins) => ({
            id: ins.id,
            memeAssetId: ins.memeAssetId,
            memeTitle: ins.memeTitle,
            memeCategory: ins.memeCategory,
            triggerMs: ins.triggerMs,
            durationMs: ins.durationMs,
            insertMode: ins.insertMode as MemeInsertMode,
            audioMixMode: ins.audioMixMode as "duck_original" | "mute_original" | "layer_sfx",
            aiRationale: ins.aiRationale,
          })),
        })),
      }}
    />
  );
}
