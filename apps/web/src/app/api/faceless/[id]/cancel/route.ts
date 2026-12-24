import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, facelessShorts } from "@clipper/db";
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
  const [short] = await db
    .select()
    .from(facelessShorts)
    .where(
      and(
        eq(facelessShorts.id, id),
        eq(facelessShorts.workspaceId, auth.workspace.id)
      )
    )
    .limit(1);

  if (!short) {
    return NextResponse.json({ error: "Short not found" }, { status: 404 });
  }

  if (short.status !== "completed" && short.status !== "failed") {
    await db
      .update(facelessShorts)
      .set({
        status: "failed",
        stageMessage: "Stopped by user",
        errorMessage: "Stopped by user",
        updatedAt: new Date(),
      })
      .where(eq(facelessShorts.id, id));
  }

  return NextResponse.json({ ok: true, status: "failed" });
}
