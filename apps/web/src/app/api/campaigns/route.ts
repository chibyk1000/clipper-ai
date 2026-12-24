import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, campaigns } from "@clipper/db";
import { CreateCampaignSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { draftCampaignFromRequirements } from "@/lib/campaign-drafter";
import { enqueueCampaignDraft, enqueueCampaignImage } from "@/lib/queue";
import { getMediaPublicUrl } from "@/lib/storage";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rows = await db
    .select()
    .from(campaigns)
    .where(eq(campaigns.workspaceId, auth.workspace.id))
    .orderBy(desc(campaigns.createdAt))
    .limit(50);

  return NextResponse.json({
    campaigns: rows.map((c) => ({
      ...c,
      generatedImageUrl: getMediaPublicUrl(c.generatedImageR2Key),
      generatedThumbUrl: getMediaPublicUrl(c.generatedThumbR2Key),
    })),
  });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await req.json();
    const parsed = CreateCampaignSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid campaign requirements" },
        { status: 400 }
      );
    }

    const { name, requirementsText, imageModelId, generateImage } = parsed.data;
    const drafted = await draftCampaignFromRequirements(requirementsText, name);
    const useModalDeepSeek =
      Boolean(process.env.MODAL_WORKER_WEBHOOK_URL?.trim()) &&
      process.env.PREFER_LOCAL_WORKER !== "true";

    const [created] = await db
      .insert(campaigns)
      .values({
        workspaceId: auth.workspace.id,
        name: drafted.name,
        requirementsText,
        status: useModalDeepSeek || generateImage ? "drafting" : "ready",
        aiModelUsed: useModalDeepSeek
          ? "deepseek-r1-distill-qwen-7b (analyzing…)"
          : drafted.modelUsed,
        imageModelId,
        draftPlan: drafted.plan,
      })
      .returning();

    if (useModalDeepSeek) {
      await enqueueCampaignDraft(created.id, generateImage);
    } else if (generateImage) {
      await enqueueCampaignImage(created.id);
    }

    return NextResponse.json(
      {
        campaign: {
          ...created,
          generatedImageUrl: getMediaPublicUrl(created.generatedImageR2Key),
          generatedThumbUrl: getMediaPublicUrl(created.generatedThumbR2Key),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[api/campaigns POST]", err);
    return NextResponse.json({ error: "Failed to draft campaign." }, { status: 500 });
  }
}
