import { notFound } from "next/navigation";
import { and, desc, eq, isNull, or } from "drizzle-orm";
import { db, clips, projects, clipMemeInserts, memeAssets, campaigns } from "@clipper/db";
import type { ClipOverlayConfig, EditedWord, LayoutMode, MemeInsertMode } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { getDefaultWatermarkOffsets } from "@/lib/campaign-helpers";
import { getMediaPublicUrl } from "@/lib/storage";
import { ClipStudioEditor } from "@/components/studio/ClipStudioEditor";

export default async function StudioClipPage({
  params,
}: {
  params: Promise<{ clipId: string }>;
}) {
  const auth = await getAuthContext();
  if (!auth) return null;

  const { clipId } = await params;
  const rows = await db
    .select({ clip: clips, project: projects })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, clipId), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  const row = rows[0];
  if (!row) notFound();

  const insertRows = await db
    .select({
      id: clipMemeInserts.id,
      memeAssetId: clipMemeInserts.memeAssetId,
      triggerMs: clipMemeInserts.triggerMs,
      durationMs: clipMemeInserts.durationMs,
      insertMode: clipMemeInserts.insertMode,
      audioMixMode: clipMemeInserts.audioMixMode,
      aiRationale: clipMemeInserts.aiRationale,
      memeTitle: memeAssets.title,
    })
    .from(clipMemeInserts)
    .innerJoin(memeAssets, eq(clipMemeInserts.memeAssetId, memeAssets.id))
    .where(eq(clipMemeInserts.clipId, clipId));

  const memeRows = await db
    .select()
    .from(memeAssets)
    .where(or(isNull(memeAssets.workspaceId), eq(memeAssets.workspaceId, auth.workspace.id)))
    .orderBy(desc(memeAssets.createdAt));

  // Resolve per-clip overlay config (prefer saved clip override, else inherit project campaign)
  let overlayConfig: ClipOverlayConfig = {
    enableImageOverlay: false,
    imageR2Key: null,
    imagePlacement: "bottom_right_watermark",
    imageOpacity: 0.9,
    imageScalePct: 42,
    imageOffsetX: 36,
    imageOffsetY: 260,
    imageStartPct: 0,
    imageDurationSec: 0,
    enableHookOverlay: false,
    hookText: "",
    enableBadgeOverlay: false,
    badgeText: "",
    enableCtaOverlay: false,
    ctaText: "",
    textOverlays: [],
  };

  const savedStyle = row.clip.captionStyle as {
    presetId: string;
    overlayConfig?: Partial<ClipOverlayConfig>;
  };

  if (savedStyle?.overlayConfig) {
    const mergedPlacement =
      savedStyle.overlayConfig.imagePlacement ?? overlayConfig.imagePlacement;
    const defOff = getDefaultWatermarkOffsets(mergedPlacement);
    overlayConfig = {
      ...overlayConfig,
      ...savedStyle.overlayConfig,
      imageOffsetX: savedStyle.overlayConfig.imageOffsetX ?? defOff.x,
      imageOffsetY: savedStyle.overlayConfig.imageOffsetY ?? defOff.y,
    };
  } else {
    const campId = (row.project.settings as Record<string, unknown> | null)?.campaignId;
    if (typeof campId === "string" && campId) {
      const [camp] = await db
        .select()
        .from(campaigns)
        .where(and(eq(campaigns.id, campId), eq(campaigns.workspaceId, auth.workspace.id)))
        .limit(1);
      if (camp?.draftPlan) {
        const dp = camp.draftPlan;
        const placement = dp.imagePlacement ?? "bottom_right_watermark";
        const defOff = getDefaultWatermarkOffsets(placement);
        overlayConfig = {
          enableImageOverlay: Boolean(dp.enableImageOverlay ?? true) && Boolean(camp.generatedImageR2Key),
          imageR2Key: camp.generatedImageR2Key ?? null,
          imagePlacement: placement,
          imageOpacity: dp.imageOpacity ?? 0.9,
          imageScalePct: dp.imageScalePct ?? 42,
          imageOffsetX: dp.imageOffsetX ?? defOff.x,
          imageOffsetY: dp.imageOffsetY ?? defOff.y,
          imageStartPct: dp.imageStartPct ?? 0,
          imageDurationSec: dp.imageDurationSec ?? 0,
          enableHookOverlay: Boolean(dp.enableHookOverlay),
          hookText: dp.hookText ?? "",
          enableBadgeOverlay: Boolean(dp.enableBadgeOverlay),
          badgeText: dp.badgeText ?? "",
          enableCtaOverlay: Boolean(dp.enableCtaOverlay),
          ctaText: dp.ctaText ?? "",
          textOverlays: dp.textOverlays ?? [],
        };
      }
    }
  }

  return (
    <ClipStudioEditor
      initialClip={{
        id: row.clip.id,
        projectId: row.project.id,
        projectTitle: row.project.title,
        projectDurationMs: (row.project.durationSeconds ?? 60) * 1000,
        title: row.clip.title,
        hookSummary: row.clip.hookSummary,
        startMs: row.clip.startMs,
        endMs: row.clip.endMs,
        catchScore: row.clip.catchScore,
        layoutMode: row.clip.layoutMode as LayoutMode,
        facecamBox: row.clip.facecamBox,
        captionStyle: row.clip.captionStyle,
        overlayConfig,
        overlayImageUrl: getMediaPublicUrl(overlayConfig.imageR2Key),
        editedWords: (row.clip.editedWords ?? []) as EditedWord[],
        videoUrl: getMediaPublicUrl(row.clip.videoR2Key),
        thumbnailUrl: getMediaPublicUrl(row.clip.thumbnailR2Key),
        sourceFrameUrl: `/api/clips/${row.clip.id}/frame`,
        renderStatus: row.clip.renderStatus,
        memeInserts: insertRows.map((ins) => ({
          id: ins.id,
          memeAssetId: ins.memeAssetId,
          memeTitle: ins.memeTitle,
          triggerMs: ins.triggerMs,
          durationMs: ins.durationMs,
          insertMode: ins.insertMode as MemeInsertMode,
          audioMixMode: ins.audioMixMode as "duck_original" | "mute_original" | "layer_sfx",
          aiRationale: ins.aiRationale,
        })),
      }}
      availableMemes={memeRows.map((m) => ({
        id: m.id,
        title: m.title,
        category: m.category,
        insertMode: m.insertMode,
        durationMs: m.durationMs,
        videoUrl: getMediaPublicUrl(m.videoR2Key),
      }))}
    />
  );
}
