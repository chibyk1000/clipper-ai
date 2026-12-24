import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, streamChannels } from "@clipper/db";

/**
 * Incoming webhook receiver for streaming platforms:
 * - POST /api/webhooks/streams/kick   (Kick Official API livestream.status.updated)
 * - POST /api/webhooks/streams/twitch (Twitch EventSub stream.online / stream.offline + verification challenge)
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ platform: string }> }
) {
  const { platform } = await context.params;
  const normPlatform = platform.toLowerCase();
  if (!["kick", "twitch", "youtube", "rumble"].includes(normPlatform)) {
    return NextResponse.json({ error: "Unsupported platform" }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  // Twitch EventSub webhook verification handshake
  const msgType = req.headers.get("twitch-eventsub-message-type");
  if (normPlatform === "twitch" && msgType === "webhook_callback_verification") {
    const challenge = typeof body.challenge === "string" ? body.challenge : "";
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  let handle: string | null = null;
  let isLive: boolean | null = null;

  if (normPlatform === "kick") {
    const broadcaster = body.broadcaster as Record<string, unknown> | undefined;
    const slug = broadcaster?.channel_slug ?? broadcaster?.username ?? body.channel_slug;
    if (typeof slug === "string") handle = slug.toLowerCase();
    if (typeof body.is_live === "boolean") isLive = body.is_live;
  } else if (normPlatform === "twitch") {
    const sub = body.subscription as Record<string, unknown> | undefined;
    const ev = body.event as Record<string, unknown> | undefined;
    const login = ev?.broadcaster_user_login;
    if (typeof login === "string") handle = login.toLowerCase();
    if (sub?.type === "stream.online") isLive = true;
    if (sub?.type === "stream.offline") isLive = false;
  }

  if (handle && isLive !== null) {
    await db
      .update(streamChannels)
      .set({ isLive, lastCheckedAt: new Date() })
      .where(
        and(
          eq(streamChannels.platform, normPlatform),
          eq(streamChannels.channelHandle, handle)
        )
      );
  }

  return NextResponse.json({ ok: true, platform: normPlatform, handle, isLive });
}
