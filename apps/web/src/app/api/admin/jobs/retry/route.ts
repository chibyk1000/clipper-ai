import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, projects, aiGenerations, facelessShorts } from "@clipper/db";
import { requireAdminContext } from "@/lib/auth";
import {
  enqueueProjectProcessing,
  enqueueAiGeneration,
  enqueueFacelessShort,
} from "@/lib/queue";

const RetryJobSchema = z.object({
  kind: z.enum(["project", "ai_generation", "faceless_short"]),
  targetId: z.string().uuid(),
});

export async function POST(req: Request) {
  const admin = await requireAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden — Super Admin only" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = RetryJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid retry payload" }, { status: 400 });
  }

  const { kind, targetId } = parsed.data;

  if (kind === "project") {
    await db
      .update(projects)
      .set({
        status: "QUEUED",
        progress: 5,
        stageMessage: "Re-queued by Super Admin",
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, targetId));
    await enqueueProjectProcessing(targetId);
  } else if (kind === "ai_generation") {
    await db
      .update(aiGenerations)
      .set({
        status: "queued",
        errorMessage: null,
      })
      .where(eq(aiGenerations.id, targetId));
    await enqueueAiGeneration(targetId);
  } else if (kind === "faceless_short") {
    await db
      .update(facelessShorts)
      .set({
        status: "queued",
        progress: 5,
        stageMessage: "Re-queued by Super Admin",
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(facelessShorts.id, targetId));
    await enqueueFacelessShort(targetId);
  }

  return NextResponse.json({ ok: true, kind, targetId });
}
