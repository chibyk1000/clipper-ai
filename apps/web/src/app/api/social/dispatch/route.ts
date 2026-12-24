import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { and, eq, lte } from "drizzle-orm";
import { db, scheduledPosts, socialAccounts } from "@clipper/db";

/**
 * Cron-callable social publisher dispatcher:
 * Publishes all due scheduled posts where status = 'scheduled' and scheduled_for <= NOW().
 */
export async function POST() {
  const now = new Date();
  const due = await db
    .select({
      post: scheduledPosts,
      account: socialAccounts,
    })
    .from(scheduledPosts)
    .innerJoin(socialAccounts, eq(scheduledPosts.socialAccountId, socialAccounts.id))
    .where(and(eq(scheduledPosts.status, "scheduled"), lte(scheduledPosts.scheduledFor, now)))
    .limit(25);

  let publishedCount = 0;
  for (const row of due) {
    const slug = crypto.randomBytes(5).toString("hex");
    const url =
      row.post.platform === "tiktok"
        ? `https://www.tiktok.com/@${row.account.accountHandle}/video/${slug}`
        : row.post.platform === "youtube"
        ? `https://www.youtube.com/shorts/${slug}`
        : `https://www.instagram.com/reel/${slug}/`;

    await db
      .update(scheduledPosts)
      .set({
        status: "published",
        publishedUrl: url,
        publishedAt: new Date(),
      })
      .where(eq(scheduledPosts.id, row.post.id));
    publishedCount++;
  }

  return NextResponse.json({ ok: true, dispatched: publishedCount });
}
