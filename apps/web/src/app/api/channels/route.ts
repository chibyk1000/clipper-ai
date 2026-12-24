import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import { db, streamChannels } from "@clipper/db";
import { CreateChannelSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const channels = await db
    .select()
    .from(streamChannels)
    .where(eq(streamChannels.workspaceId, auth.workspace.id))
    .orderBy(desc(streamChannels.createdAt));

  return NextResponse.json({ channels });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = CreateChannelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid channel" }, { status: 400 });
  }

  const handle = parsed.data.channelHandle
    .trim()
    .replace(/^@/, "")
    .replace(/^https?:\/\/(www\.)?(kick\.com|twitch\.tv|youtube\.com|rumble\.com)\//i, "")
    .split("/")[0];

  const [channel] = await db
    .insert(streamChannels)
    .values({
      workspaceId: auth.workspace.id,
      platform: parsed.data.platform,
      channelHandle: handle,
      autoClipLive: parsed.data.autoClipLive,
      defaultLayoutMode: parsed.data.layoutMode,
      defaultMemeIntensity: parsed.data.memeIntensity,
      triggerSettings: {
        chatZscoreThreshold: parsed.data.chatZscoreThreshold,
        discordWebhookUrl: parsed.data.discordWebhookUrl || undefined,
      },
    })
    .returning();

  return NextResponse.json({ channel }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  await db
    .delete(streamChannels)
    .where(and(eq(streamChannels.id, id), eq(streamChannels.workspaceId, auth.workspace.id)));

  return NextResponse.json({ ok: true });
}
