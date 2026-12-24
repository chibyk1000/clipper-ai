import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, socialAccounts } from "@clipper/db";
import { ConnectSocialAccountSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const accounts = await db
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.workspaceId, auth.workspace.id))
    .orderBy(desc(socialAccounts.createdAt));

  return NextResponse.json({ accounts });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = ConnectSocialAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid social account" },
      { status: 400 }
    );
  }

  const handle = parsed.data.accountHandle.trim().replace(/^@/, "");
  const [account] = await db
    .insert(socialAccounts)
    .values({
      workspaceId: auth.workspace.id,
      platform: parsed.data.platform,
      accountHandle: handle,
      displayName: parsed.data.displayName?.trim() || `@${handle}`,
      status: "connected",
    })
    .returning();

  return NextResponse.json({ account }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await db
    .delete(socialAccounts)
    .where(and(eq(socialAccounts.id, id), eq(socialAccounts.workspaceId, auth.workspace.id)));

  return NextResponse.json({ ok: true });
}
