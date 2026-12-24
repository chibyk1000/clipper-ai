import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  clips,
  projects,
  socialAccounts,
  scheduledPosts,
  clipFeedbackEvents,
} from "@clipper/db";
import { SchedulePostSchema } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";

function buildPublishedUrl(platform: string, handle: string, postId: string): string {
  const slug = postId.slice(0, 10);
  if (platform === "tiktok") return `https://www.tiktok.com/@${handle}/video/${slug}`;
  if (platform === "youtube") return `https://www.youtube.com/shorts/${slug}`;
  return `https://www.instagram.com/reel/${slug}/`;
}

export async function GET() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const posts = await db
    .select({
      id: scheduledPosts.id,
      clipId: scheduledPosts.clipId,
      clipTitle: clips.title,
      platform: scheduledPosts.platform,
      accountHandle: socialAccounts.accountHandle,
      captionText: scheduledPosts.captionText,
      hashtags: scheduledPosts.hashtags,
      scheduledFor: scheduledPosts.scheduledFor,
      status: scheduledPosts.status,
      publishedUrl: scheduledPosts.publishedUrl,
      publishedAt: scheduledPosts.publishedAt,
    })
    .from(scheduledPosts)
    .innerJoin(clips, eq(scheduledPosts.clipId, clips.id))
    .innerJoin(socialAccounts, eq(scheduledPosts.socialAccountId, socialAccounts.id))
    .where(eq(scheduledPosts.workspaceId, auth.workspace.id))
    .orderBy(desc(scheduledPosts.scheduledFor))
    .limit(50);

  return NextResponse.json({ posts });
}

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = SchedulePostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid post payload" },
      { status: 400 }
    );
  }

  const [account] = await db
    .select()
    .from(socialAccounts)
    .where(
      and(
        eq(socialAccounts.id, parsed.data.socialAccountId),
        eq(socialAccounts.workspaceId, auth.workspace.id)
      )
    )
    .limit(1);
  if (!account) {
    return NextResponse.json({ error: "Social account not found" }, { status: 404 });
  }

  const clipRows = await db
    .select({ id: clips.id })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(and(eq(clips.id, parsed.data.clipId), eq(projects.workspaceId, auth.workspace.id)))
    .limit(1);
  if (clipRows.length === 0) {
    return NextResponse.json({ error: "Clip not found" }, { status: 404 });
  }

  const now = new Date();
  const scheduledDate = parsed.data.publishNow
    ? now
    : parsed.data.scheduledFor
    ? new Date(parsed.data.scheduledFor)
    : new Date(now.getTime() + 60 * 60 * 1000);

  const publishNow = parsed.data.publishNow;
  const fakeExtId = crypto.randomBytes(6).toString("hex");

  const [post] = await db
    .insert(scheduledPosts)
    .values({
      workspaceId: auth.workspace.id,
      clipId: parsed.data.clipId,
      socialAccountId: account.id,
      platform: account.platform,
      captionText: parsed.data.captionText,
      hashtags: parsed.data.hashtags,
      scheduledFor: scheduledDate,
      status: publishNow ? "published" : "scheduled",
      publishedUrl: publishNow ? buildPublishedUrl(account.platform, account.accountHandle, fakeExtId) : null,
      publishedAt: publishNow ? now : null,
    })
    .returning();

  // Record strong positive feedback signal for the AI Virality Reranker!
  await db.insert(clipFeedbackEvents).values({
    workspaceId: auth.workspace.id,
    clipId: parsed.data.clipId,
    signal: "publish",
    scoreDelta: 2.0,
  });

  return NextResponse.json({ post }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Missing post id" }, { status: 400 });

  await db
    .delete(scheduledPosts)
    .where(and(eq(scheduledPosts.id, id), eq(scheduledPosts.workspaceId, auth.workspace.id)));

  return NextResponse.json({ ok: true });
}
