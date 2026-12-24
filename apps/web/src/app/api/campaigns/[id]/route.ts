import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, campaigns } from "@clipper/db";
import { UpdateCampaignSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { enqueueCampaignDraft, enqueueCampaignImage } from "@/lib/queue";
import { deleteStoredObjects, getMediaPublicUrl } from "@/lib/storage";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [row] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!row) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  return NextResponse.json({
    campaign: {
      ...row,
      generatedImageUrl: getMediaPublicUrl(row.generatedImageR2Key),
      generatedThumbUrl: getMediaPublicUrl(row.generatedThumbR2Key),
    },
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = UpdateCampaignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid campaign update" },
      { status: 400 }
    );
  }

  const [existing] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!existing) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  const updates: Partial<typeof campaigns.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.requirementsText !== undefined) {
    updates.requirementsText = parsed.data.requirementsText;
  }
  if (parsed.data.draftPlan !== undefined) {
    updates.draftPlan = parsed.data.draftPlan;
  }
  if (parsed.data.imageModelId !== undefined) {
    updates.imageModelId = parsed.data.imageModelId;
  }
  if (parsed.data.redraftWithDeepSeek) {
    updates.status = "drafting";
    updates.aiModelUsed = "deepseek-r1-distill-qwen-7b (analyzing…)";
    updates.errorMessage = null;
  } else if (parsed.data.regenerateImage) {
    updates.status = "drafting";
    updates.errorMessage = null;
  }

  const [updated] = await db
    .update(campaigns)
    .set(updates)
    .where(eq(campaigns.id, id))
    .returning();

  if (parsed.data.redraftWithDeepSeek) {
    await enqueueCampaignDraft(id, Boolean(parsed.data.regenerateImage));
  } else if (parsed.data.regenerateImage) {
    await enqueueCampaignImage(id);
  }

  return NextResponse.json({
    campaign: {
      ...updated,
      generatedImageUrl: getMediaPublicUrl(updated.generatedImageR2Key),
      generatedThumbUrl: getMediaPublicUrl(updated.generatedThumbR2Key),
    },
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [existing] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!existing) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });

  await db.delete(campaigns).where(eq(campaigns.id, id));
  await deleteStoredObjects([existing.generatedImageR2Key, existing.generatedThumbR2Key]);

  return NextResponse.json({ ok: true });
}
