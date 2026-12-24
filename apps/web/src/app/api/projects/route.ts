import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db, projects, workspaces, creditLedger, clips } from "@clipper/db";
import {
  CreateProjectSchema,
  estimateReservationSeconds,
  parseStreamOrVideoUrl,
} from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { enqueueProjectProcessing } from "@/lib/queue";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select({
      id: projects.id,
      title: projects.title,
      sourceType: projects.sourceType,
      sourceUrl: projects.sourceUrl,
      durationSeconds: projects.durationSeconds,
      status: projects.status,
      progress: projects.progress,
      stageMessage: projects.stageMessage,
      errorMessage: projects.errorMessage,
      settings: projects.settings,
      createdAt: projects.createdAt,
      clipCount: sql<number>`(SELECT COUNT(*)::int FROM ${clips} WHERE ${clips.projectId} = ${projects.id})`,
    })
    .from(projects)
    .where(eq(projects.workspaceId, auth.workspace.id))
    .orderBy(desc(projects.createdAt))
    .limit(50);

  return NextResponse.json({ projects: rows });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = CreateProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid project parameters" },
        { status: 400 }
      );
    }

    const { sourceUrl, uploadedR2Key, settings } = parsed.data;
    if (!sourceUrl && !uploadedR2Key) {
      return NextResponse.json(
        { error: "Provide a Kick, Twitch, YouTube, Rumble URL or upload a video file." },
        { status: 400 }
      );
    }

    let sourceType = "upload";
    let normalizedUrl: string | null = null;
    let derivedTitle = parsed.data.title?.trim();

    if (sourceUrl) {
      const info = parseStreamOrVideoUrl(sourceUrl);
      if (!info) {
        return NextResponse.json(
          { error: "Unsupported URL. Paste a Kick, Twitch, YouTube, Rumble, or direct MP4/HLS link." },
          { status: 400 }
        );
      }
      sourceType = info.sourceType;
      normalizedUrl = info.normalizedUrl;
      if (!derivedTitle) derivedTitle = info.displayLabel;
    } else if (!derivedTitle) {
      derivedTitle = "Uploaded Video Clip Project";
    }

    // Reserve estimated credits atomically
    const reserveSecs = estimateReservationSeconds(undefined);
    if (auth.workspace.creditBalanceSeconds < 30) {
      return NextResponse.json(
        { error: "Not enough credits remaining. Upgrade your plan or top up minutes." },
        { status: 402 }
      );
    }
    const actualReserve = Math.min(reserveSecs, auth.workspace.creditBalanceSeconds);

    const [project] = await db
      .insert(projects)
      .values({
        workspaceId: auth.workspace.id,
        title: derivedTitle,
        sourceType,
        sourceUrl: normalizedUrl,
        sourceR2Key: uploadedR2Key ?? null,
        status: "QUEUED",
        progress: 5,
        stageMessage: "Queued for AI high-catching & meme pipeline",
        settings,
      })
      .returning();

    await db.insert(creditLedger).values({
      workspaceId: auth.workspace.id,
      projectId: project.id,
      type: "reserve",
      deltaSeconds: -actualReserve,
      note: `Reserved credits for "${project.title}"`,
      idempotencyKey: `reserve:${project.id}`,
    });

    await db
      .update(workspaces)
      .set({
        creditBalanceSeconds: sql`GREATEST(0, ${workspaces.creditBalanceSeconds} - ${actualReserve})`,
      })
      .where(eq(workspaces.id, auth.workspace.id));

    await enqueueProjectProcessing(project.id);

    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    console.error("[api/projects POST]", err);
    return NextResponse.json({ error: "Failed to create project." }, { status: 500 });
  }
}
