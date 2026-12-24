import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, streamChannels } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await context.params;
  const [channel] = await db
    .select()
    .from(streamChannels)
    .where(and(eq(streamChannels.id, id), eq(streamChannels.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!channel) return NextResponse.json({ error: "Channel not found" }, { status: 404 });

  const webhookUrl = channel.triggerSettings?.discordWebhookUrl?.trim();
  if (!webhookUrl) {
    return NextResponse.json(
      { error: "No Discord webhook URL is configured for this channel." },
      { status: 400 }
    );
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const payload = {
    username: "Clipper AI · Live Auto-Clipper",
    embeds: [
      {
        title: `✅ Connected Live Alerts for @${channel.channelHandle}`,
        description: `Clipper AI will post instant clips here whenever **${channel.platform.toUpperCase()}** chat spikes above **${(
          channel.triggerSettings?.chatZscoreThreshold ?? 3.0
        ).toFixed(1)}σ**.`,
        color: channel.platform === "kick" ? 0x53fc18 : 0x9146ff,
        url: `${appUrl}/dashboard/live`,
        footer: { text: "Clipper AI · Phase 3 Live Stream Watcher" },
      },
    ],
  };

  try {
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!resp.ok) {
      return NextResponse.json(
        { error: `Discord returned HTTP ${resp.status}. Verify the webhook URL.` },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Failed to reach Discord webhook URL." }, { status: 502 });
  }
}
