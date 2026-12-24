import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, clips, projects, clipShareLinks } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const rows = await db
    .select({ clipId: clips.id })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, id), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);

  if (rows.length === 0) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  const [existing] = await db
    .select()
    .from(clipShareLinks)
    .where(eq(clipShareLinks.clipId, id))
    .limit(1);

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  if (existing) {
    return NextResponse.json({
      token: existing.token,
      shareUrl: `${appUrl}/share/${existing.token}`,
    });
  }

  const token = crypto.randomBytes(9).toString("base64url");
  const [created] = await db
    .insert(clipShareLinks)
    .values({
      clipId: id,
      token,
      allowDownload: true,
    })
    .returning();

  return NextResponse.json(
    {
      token: created.token,
      shareUrl: `${appUrl}/share/${created.token}`,
    },
    { status: 201 }
  );
}
