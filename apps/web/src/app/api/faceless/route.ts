import { NextResponse } from "next/server";
import { desc, eq, sql } from "drizzle-orm";
import { db, facelessShorts, creditLedger, workspaces } from "@clipper/db";
import { CreateFacelessShortSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { enqueueFacelessShort } from "@/lib/queue";
import { getMediaPublicUrl } from "@/lib/storage";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select()
    .from(facelessShorts)
    .where(eq(facelessShorts.workspaceId, auth.workspace.id))
    .orderBy(desc(facelessShorts.createdAt))
    .limit(30);

  return NextResponse.json({
    shorts: rows.map((s) => ({
      ...s,
      videoUrl: getMediaPublicUrl(s.videoR2Key),
      thumbnailUrl: getMediaPublicUrl(s.thumbnailR2Key),
    })),
  });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateFacelessShortSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid faceless short request" },
      { status: 400 }
    );
  }

  const creditSeconds = 6 * 60; // 6 credits per complete AI Faceless Short
  if (auth.workspace.creditBalanceSeconds < creditSeconds) {
    return NextResponse.json(
      { error: "Not enough credits (Faceless Shorts cost 6 credits). Upgrade or top up on Credits & Plans." },
      { status: 402 }
    );
  }

  const [created] = await db
    .insert(facelessShorts)
    .values({
      workspaceId: auth.workspace.id,
      title: parsed.data.title.trim(),
      template: parsed.data.template,
      topicOrScript: parsed.data.topicOrScript.trim(),
      videoModelId: parsed.data.videoModelId,
      imageModelId: parsed.data.imageModelId,
      voicePreset: parsed.data.voicePreset,
      captionPreset: parsed.data.captionPreset,
      durationSeconds: parsed.data.durationSeconds,
      status: "queued",
      progress: 8,
      stageMessage: "Queued for Viblo-style Faceless Shorts pipeline",
    })
    .returning();

  await db.insert(creditLedger).values({
    workspaceId: auth.workspace.id,
    type: "settle",
    deltaSeconds: -creditSeconds,
    note: `Faceless Short "${created.title}" (${created.videoModelId})`,
    idempotencyKey: `faceless:${created.id}`,
  });

  await db
    .update(workspaces)
    .set({
      creditBalanceSeconds: sql`GREATEST(0, ${workspaces.creditBalanceSeconds} - ${creditSeconds})`,
    })
    .where(eq(workspaces.id, auth.workspace.id));

  await enqueueFacelessShort(created.id);

  return NextResponse.json(
    {
      short: {
        ...created,
        videoUrl: null,
        thumbnailUrl: null,
      },
    },
    { status: 201 }
  );
}
