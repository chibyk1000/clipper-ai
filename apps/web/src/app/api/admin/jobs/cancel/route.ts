import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  db,
  projects,
  pipelineJobs,
  aiGenerations,
  facelessShorts,
} from "@clipper/db";
import { requireAdminContext } from "@/lib/auth";

const CancelJobSchema = z.object({
  kind: z.enum(["project", "ai_generation", "faceless_short"]),
  targetId: z.string().uuid(),
});

export async function POST(req: Request) {
  const admin = await requireAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden — Super Admin only" }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = CancelJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cancel payload" }, { status: 400 });
  }

  const { kind, targetId } = parsed.data;

  if (kind === "project") {
    await db
      .update(projects)
      .set({
        status: "FAILED",
        stageMessage: "Stopped by Super Admin",
        errorMessage: "Stopped by Super Admin",
        updatedAt: new Date(),
      })
      .where(eq(projects.id, targetId));

    await db
      .update(pipelineJobs)
      .set({
        status: "failed",
        errorMessage: "Stopped by Super Admin",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(pipelineJobs.projectId, targetId),
          inArray(pipelineJobs.status, ["pending", "running"])
        )
      );
  } else if (kind === "ai_generation") {
    await db
      .update(aiGenerations)
      .set({
        status: "failed",
        errorMessage: "Stopped by Super Admin",
      })
      .where(eq(aiGenerations.id, targetId));
  } else if (kind === "faceless_short") {
    await db
      .update(facelessShorts)
      .set({
        status: "failed",
        stageMessage: "Stopped by Super Admin",
        errorMessage: "Stopped by Super Admin",
        updatedAt: new Date(),
      })
      .where(eq(facelessShorts.id, targetId));
  }

  return NextResponse.json({ ok: true, kind, targetId });
}
