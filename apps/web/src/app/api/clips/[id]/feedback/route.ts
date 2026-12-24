import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, clips, projects, clipFeedbackEvents } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

const FeedbackSchema = z.object({
  signal: z.enum(["export", "publish", "approve", "discard", "meme_edit"]),
});

const SIGNAL_WEIGHTS: Record<string, number> = {
  publish: 2.0,
  export: 1.5,
  approve: 1.2,
  meme_edit: 0.6,
  discard: -1.5,
};

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json();
  const parsed = FeedbackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid signal" }, { status: 400 });
  }

  const rows = await db
    .select({ clipId: clips.id })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  await db.insert(clipFeedbackEvents).values({
    workspaceId: auth.workspace.id,
    clipId: id,
    signal: parsed.data.signal,
    scoreDelta: SIGNAL_WEIGHTS[parsed.data.signal] ?? 1.0,
  });

  return NextResponse.json({ ok: true });
}
