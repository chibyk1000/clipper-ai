import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, projects, clips, hypeEvents, campaigns } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { readStoredJson } from "@/lib/storage";
import { getDefaultWatermarkOffsets } from "@/lib/campaign-helpers";

interface StoredWord {
  text: string;
  start_ms?: number;
  end_ms?: number;
  startMs?: number;
  endMs?: number;
  speaker?: string;
}

interface StoredTranscript {
  durationMs?: number;
  words?: StoredWord[];
}

const HOOK_KEYWORDS = new Set([
  "wait",
  "bro",
  "chat",
  "clip",
  "no",
  "way",
  "insane",
  "crazy",
  "never",
  "watch",
  "stop",
  "serious",
  "what",
  "how",
  "secret",
  "mistake",
  "failed",
  "exposed",
  "omg",
  "god",
  "clutch",
  "wtf",
  "cooked",
  "fraud",
  "scam",
]);

function normWords(raw: StoredWord[]): Array<{
  text: string;
  startMs: number;
  endMs: number;
  speaker?: string;
}> {
  return raw
    .map((w) => ({
      text: String(w.text ?? "").trim(),
      startMs: Math.max(0, Math.round(Number(w.startMs ?? w.start_ms ?? 0))),
      endMs: Math.max(1, Math.round(Number(w.endMs ?? w.end_ms ?? 50))),
      speaker: w.speaker ? String(w.speaker) : undefined,
    }))
    .filter((w) => w.text.length > 0)
    .sort((a, b) => a.startMs - b.startMs);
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

  let body: { minClipSeconds?: number; maxClipSeconds?: number; maxNewClips?: number } = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    body = {};
  }

  const settings = (project.settings ?? {}) as Record<string, unknown>;
  const reqMinS = Math.max(
    10,
    Math.min(180, Number(body.minClipSeconds ?? settings.minClipSeconds ?? 15))
  );
  const reqMaxS = Math.max(
    reqMinS,
    Math.min(180, Number(body.maxClipSeconds ?? settings.maxClipSeconds ?? 60))
  );
  const maxNewClips = Math.max(1, Math.min(30, Number(body.maxNewClips ?? 18)));

  const transcript = await readStoredJson<StoredTranscript>(project.transcriptR2Key);
  const allWords = normWords(transcript?.words ?? []);
  const durationMs = Math.max(
    (project.durationSeconds ?? 0) * 1000,
    Number(transcript?.durationMs ?? 0),
    allWords.length > 0 ? allWords[allWords.length - 1].endMs : 0
  );

  if (durationMs < 10_000) {
    return NextResponse.json(
      { error: "Source video duration is too short or not analyzed yet." },
      { status: 400 }
    );
  }

  const existingClips = await db
    .select({ startMs: clips.startMs, endMs: clips.endMs })
    .from(clips)
    .where(eq(clips.projectId, project.id));

  const hypes = await db
    .select()
    .from(hypeEvents)
    .where(eq(hypeEvents.projectId, project.id));

  // Build inherited campaign overlay config if linked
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

  const totalSec = Math.floor(durationMs / 1000);
  const effMaxS = Math.min(reqMaxS, totalSec);
  const effMinS = Math.min(reqMinS, effMaxS);
  const winS = Math.max(10, Math.min(effMaxS, Math.round((effMinS + effMaxS) / 2)));
  const strideS = Math.max(5, Math.min(20, Math.floor(winS / 3)));

  type Candidate = {
    score: number;
    startMs: number;
    endMs: number;
    hookS: number;
    audioS: number;
    visS: number;
    chatS: number;
    title: string;
    rationale: string;
    relWords: Array<{ text: string; startMs: number; endMs: number; speaker?: string }>;
  };

  const windows: Candidate[] = [];
  for (let startS = 0; startS <= Math.max(0, totalSec - winS); startS += strideS) {
    const endS = Math.min(totalSec, startS + winS);
    const sMs = startS * 1000;
    const eMs = endS * 1000;

    // Skip windows overlapping existing clips by more than 25%
    const overlapsExisting = existingClips.some((ex) => {
      const inter = Math.max(0, Math.min(eMs, ex.endMs) - Math.max(sMs, ex.startMs));
      return inter > (eMs - sMs) * 0.25;
    });
    if (overlapsExisting) continue;

    const winWords = allWords.filter((w) => w.endMs > sMs && w.startMs < eMs);
    const tokens = winWords.map((w) => w.text.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const hookHits = tokens.slice(0, 12).filter((t) => HOOK_KEYWORDS.has(t)).length;
    const totalHits = tokens.filter((t) => HOOK_KEYWORDS.has(t)).length;
    const exclamations = winWords.filter((w) => w.text.includes("!") || w.text.includes("?")).length;
    const openingWords = winWords.filter((w) => w.startMs <= sMs + 3500).length;
    const openingDensity = Math.min(1, openingWords / 6);

    const winHypes = hypes.filter((h) => h.timestampMs >= sMs && h.timestampMs <= eMs);
    const openingSpike = winHypes.some((h) => h.timestampMs <= sMs + 6000);

    const maxAudio =
      winHypes.length > 0
        ? Math.max(...winHypes.map((h) => Number(h.audioHypeScore ?? 0.7)))
        : 0.52;
    const maxVis =
      winHypes.length > 0
        ? Math.max(...winHypes.map((h) => Number(h.visualActionScore ?? 0.6)))
        : 0.52;

    const narrativeVal = Math.min(
      1,
      0.34 +
        0.13 * Math.min(3, hookHits) +
        0.04 * Math.min(5, totalHits) +
        0.07 * Math.min(3, exclamations) +
        0.14 * openingDensity +
        (openingSpike ? 0.14 : 0)
    );
    const audioVal = Math.min(1, 0.42 + 0.58 * maxAudio);
    const visVal = Math.min(1, 0.42 + 0.58 * maxVis);
    const chatVal = Math.min(1, 0.7 * audioVal + 0.3 * visVal);
    const catchScore = Math.max(
      52,
      Math.min(
        98,
        Math.round((0.38 * narrativeVal + 0.32 * audioVal + 0.2 * visVal + 0.1 * chatVal) * 100)
      )
    );

    const excerpt = winWords
      .slice(0, 10)
      .map((w) => w.text)
      .join(" ")
      .trim();
    const shortTitle =
      excerpt.length >= 12
        ? excerpt.slice(0, 62)
        : `Moment at ${Math.floor(startS / 60)}:${String(startS % 60).padStart(2, "0")}`;

    const reasons: string[] = [];
    if (openingSpike) reasons.push("audio hype spike");
    if (winHypes.length >= 2) reasons.push(`${winHypes.length} energy peaks`);
    if (hookHits >= 2) reasons.push("strong spoken hook");
    if (reasons.length === 0) reasons.push("continuous dialogue arc");

    windows.push({
      score: catchScore,
      startMs: sMs,
      endMs: eMs,
      hookS: Math.round(narrativeVal * 100),
      audioS: Math.round(audioVal * 100),
      visS: Math.round(visVal * 100),
      chatS: Math.round(chatVal * 100),
      title: shortTitle,
      rationale: `Caught via ${reasons.join(", ")}.`,
      relWords: winWords.map((w) => ({
        text: w.text,
        startMs: Math.max(0, w.startMs - sMs),
        endMs: Math.max(50, w.endMs - sMs),
        ...(w.speaker ? { speaker: w.speaker } : {}),
      })),
    });
  }

  windows.sort((a, b) => b.score - a.score);

  const picked: Candidate[] = [];
  for (const cand of windows) {
    const overlapsPicked = picked.some(
      (p) => !(cand.endMs <= p.startMs + 2000 || cand.startMs >= p.endMs - 2000)
    );
    if (overlapsPicked) continue;
    picked.push(cand);
    if (picked.length >= maxNewClips) break;
  }

  if (picked.length === 0) {
    return NextResponse.json({
      addedCount: 0,
      message: "No additional non-overlapping moments left to discover.",
    });
  }

  const captionPreset = String(settings.captionPreset ?? "streamer_neon");
  const layoutMode = String(settings.layoutMode ?? "auto");
  const memeIntensity = String(settings.memeIntensity ?? "viral");

  await db.insert(clips).values(
    picked.map((cand) => ({
      projectId: project.id,
      title: cand.title,
      hookSummary: `Detected moment (${(cand.startMs / 1000).toFixed(0)}s–${(cand.endMs / 1000).toFixed(0)}s) — ${cand.rationale}`,
      startMs: cand.startMs,
      endMs: cand.endMs,
      catchScore: cand.score,
      scoreBreakdown: {
        hookNarrative: cand.hookS,
        audioHype: cand.audioS,
        visualAction: cand.visS,
        chatVelocity: cand.chatS,
        rationale: cand.rationale,
      },
      layoutMode,
      facecamBox: null,
      cropKeyframes: null,
      captionStyle: {
        presetId: captionPreset,
        ...(overlayConfig ? { overlayConfig } : {}),
      },
      editedWords: cand.relWords,
      memeIntensity,
      videoR2Key: null,
      thumbnailR2Key: null,
      renderStatus: "candidate",
    }))
  );

  return NextResponse.json({
    addedCount: picked.length,
    message: `Found ${picked.length} additional moments across your video.`,
  });
}
