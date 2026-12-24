import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, memeAssets } from "@clipper/db";
import { requireAdminContext } from "@/lib/auth";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ memeId: string }> }
) {
  const admin = await requireAdminContext();
  if (!admin) {
    return NextResponse.json({ error: "Forbidden — Super Admin only" }, { status: 403 });
  }

  const { memeId } = await context.params;
  await db.delete(memeAssets).where(eq(memeAssets.id, memeId));
  return NextResponse.json({ ok: true });
}
