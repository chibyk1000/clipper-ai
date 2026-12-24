import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, projects, clips, campaigns } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { enqueueClipRerender } from "@/lib/queue";
import { readStoredJson } from "@/lib/storage";
import { getDefaultWatermarkOffsets } from "@/lib/campaign-helpers";

const CreateCustomClipSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(5),
  title: z.string().max(140).optional(),
  renderNow: z.boolean().default(true),
});

interface StoredWord {
  text: string;
  start_ms?: number;
  end_ms?: number;
  startMs?: number;
  endMs?: number;
  speaker?: string;
}

export async function POST(
  req: Request,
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

  const parsed = CreateCustomClipSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid clip timestamps" },
      { status: 400 }
    );
  }

  const maxDurSec = Math.max(10, project.durationSeconds ?? 180);
  const startSec = Math.max(0, Math.min(maxDurSec - 5, parsed.data.startSec));
  const endSec = Math.max(startSec + 5, Math.min(maxDurSec, parsed.data.endSec));
  if (endSec - startSec > 180) {
    return NextResponse.json(
      { error: "Custom clip length cannot exceed 3 minutes (180 seconds)." },
      { status: 400 }
    );
  }

  const startMs = Math.round(startSec * 1000);
  const endMs = Math.round(endSec * 1000);

  const settings = (project.settings ?? {}) as Record<string, unknown>;
  const transcript = await readStoredJson<{ words?: StoredWord[] }>(project.transcriptR2Key);
  const relWords = (transcript?.words ?? [])
    .map((w) => ({
      text: String(w.text ?? "").trim(),
      startMs: Math.round(Number(w.startMs ?? w.start_ms ?? 0)),
      endMs: Math.round(Number(w.endMs ?? w.end_ms ?? 50)),
      speaker: w.speaker ? String(w.speaker) : undefined,
    }))
    .filter((w) => w.text.length > 0 && w.endMs > startMs && w.startMs < endMs)
    .map((w) => ({
      text: w.text,
      startMs: Math.max(0, w.startMs - startMs),
      endMs: Math.max(50, w.endMs - startMs),
      ...(w.speaker ? { speaker: w.speaker } : {}),
    }));

  // Inherit campaign overlay config if linked
  let overlayConfig: Record<string, unknown> | undefined;
  const campId = typeof settings.campaignId === "string" ? settings.campaignId : null;
  if (campId) {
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

  const excerpt = relWords
    .slice(0, 10)
    .map((w) => w.text)
    .join(" ")
    .trim();
  const fmtStart = `${Math.floor(startSec / 60)}:${String(Math.floor(startSec % 60)).padStart(2, "0")}`;
  const fmtEnd = `${Math.floor(endSec / 60)}:${String(Math.floor(endSec % 60)).padStart(2, "0")}`;
  const clipTitle =
    parsed.data.title?.trim() ||
    (excerpt.length >= 10 ? excerpt.slice(0, 62) : `Custom Clip (${fmtStart}–${fmtEnd})`);

  const [created] = await db
    .insert(clips)
    .values({
      projectId: project.id,
      title: clipTitle,
      hookSummary: `Custom clip selected by you (${fmtStart} – ${fmtEnd}).`,
      startMs,
      endMs,
      catchScore: 85,
      scoreBreakdown: {
        hookNarrative: 85,
        audioHype: 85,
        visualAction: 85,
        chatVelocity: 85,
        rationale: "Hand-picked custom clip timestamp.",
      },
      layoutMode: String(settings.layoutMode ?? "auto"),
      facecamBox: null,
      cropKeyframes: null,
      captionStyle: {
        presetId: String(settings.captionPreset ?? "streamer_neon"),
        ...(overlayConfig ? { overlayConfig } : {}),
      },
      editedWords: relWords,
      memeIntensity: String(settings.memeIntensity ?? "viral"),
      videoR2Key: null,
      thumbnailR2Key: null,
      renderStatus: parsed.data.renderNow ? "rendering" : "candidate",
    })
    .returning();

  if (parsed.data.renderNow) {
    await enqueueClipRerender(project.id, created.id);
  }

  return NextResponse.json({ clip: created }, { status: 201 });
}
