import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, streamChannels } from "@clipper/db";
import { LayoutModeSchema, MemeIntensitySchema, NormalizedBoxSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

const PatchChannelSchema = z.object({
  autoClipLive: z.boolean().optional(),
  defaultLayoutMode: LayoutModeSchema.optional(),
  defaultMemeIntensity: MemeIntensitySchema.optional(),
  defaultFacecamBox: NormalizedBoxSchema.nullable().optional(),
  chatZscoreThreshold: z.number().min(1.5).max(8).optional(),
  discordWebhookUrl: z.string().url().optional().or(z.literal("")),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const body = await req.json();
  const parsed = PatchChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid channel update" },
      { status: 400 }
    );
  }

  const [existing] = await db
    .select()
    .from(streamChannels)
    .where(and(eq(streamChannels.id, id), eq(streamChannels.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Channel not found" }, { status: 404 });
  }

  const nextTriggers = {
    chatZscoreThreshold:
      parsed.data.chatZscoreThreshold ?? existing.triggerSettings?.chatZscoreThreshold ?? 3.0,
    discordWebhookUrl:
      parsed.data.discordWebhookUrl !== undefined
        ? parsed.data.discordWebhookUrl || undefined
        : existing.triggerSettings?.discordWebhookUrl,
  };

  const [updated] = await db
    .update(streamChannels)
    .set({
      autoClipLive: parsed.data.autoClipLive ?? existing.autoClipLive,
      defaultLayoutMode: parsed.data.defaultLayoutMode ?? existing.defaultLayoutMode,
      defaultMemeIntensity: parsed.data.defaultMemeIntensity ?? existing.defaultMemeIntensity,
      defaultFacecamBox:
        parsed.data.defaultFacecamBox !== undefined
          ? parsed.data.defaultFacecamBox
          : existing.defaultFacecamBox,
      triggerSettings: nextTriggers,
    })
    .where(eq(streamChannels.id, id))
    .returning();

  return NextResponse.json({ channel: updated });
}
