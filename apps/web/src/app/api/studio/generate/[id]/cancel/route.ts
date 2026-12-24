import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, aiGenerations } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const [gen] = await db
    .select()
    .from(aiGenerations)
    .where(
      and(
        eq(aiGenerations.id, id),
        eq(aiGenerations.workspaceId, auth.workspace.id)
      )
    )
    .limit(1);

  if (!gen) {
    return NextResponse.json({ error: "Generation not found" }, { status: 404 });
  }

  if (gen.status !== "completed" && gen.status !== "failed") {
    await db
      .update(aiGenerations)
      .set({
        status: "failed",
        errorMessage: "Stopped by user",
      })
      .where(eq(aiGenerations.id, id));
  }

  return NextResponse.json({ ok: true, status: "failed" });
}
