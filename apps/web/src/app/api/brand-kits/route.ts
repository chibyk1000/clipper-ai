import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, brandKits } from "@clipper/db";
import { CreateBrandKitSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const kits = await db
    .select()
    .from(brandKits)
    .where(eq(brandKits.workspaceId, auth.workspace.id))
    .orderBy(desc(brandKits.isDefault), desc(brandKits.createdAt));

  return NextResponse.json({ brandKits: kits });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateBrandKitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid brand kit" },
      { status: 400 }
    );
  }

  if (parsed.data.isDefault) {
    await db
      .update(brandKits)
      .set({ isDefault: false })
      .where(eq(brandKits.workspaceId, auth.workspace.id));
  }

  const [kit] = await db
    .insert(brandKits)
    .values({
      workspaceId: auth.workspace.id,
      name: parsed.data.name,
      primaryColor: parsed.data.primaryColor,
      highlightColor: parsed.data.highlightColor,
      captionPresetId: parsed.data.captionPresetId,
      watermarkText: parsed.data.watermarkText || null,
      isDefault: parsed.data.isDefault,
    })
    .returning();

  return NextResponse.json({ brandKit: kit }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = (await req.json()) as { id?: string };
  if (!id) return NextResponse.json({ error: "Missing brand kit id" }, { status: 400 });

  await db
    .update(brandKits)
    .set({ isDefault: false })
    .where(eq(brandKits.workspaceId, auth.workspace.id));

  await db
    .update(brandKits)
    .set({ isDefault: true })
    .where(and(eq(brandKits.id, id), eq(brandKits.workspaceId, auth.workspace.id)));

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await db
    .delete(brandKits)
    .where(and(eq(brandKits.id, id), eq(brandKits.workspaceId, auth.workspace.id)));

  return NextResponse.json({ ok: true });
}
