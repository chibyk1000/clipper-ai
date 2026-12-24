import { desc, eq } from "drizzle-orm";
import { db, socialAccounts, scheduledPosts, clips, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { SocialPublisherClient } from "@/components/SocialPublisherClient";

export default async function PublishPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const accounts = await db
    .select()
    .from(socialAccounts)
    .where(eq(socialAccounts.workspaceId, auth.workspace.id))
    .orderBy(desc(socialAccounts.createdAt));

  const postRows = await db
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
    })
    .from(scheduledPosts)
    .innerJoin(clips, eq(scheduledPosts.clipId, clips.id))
    .innerJoin(socialAccounts, eq(scheduledPosts.socialAccountId, socialAccounts.id))
    .where(eq(scheduledPosts.workspaceId, auth.workspace.id))
    .orderBy(desc(scheduledPosts.scheduledFor))
    .limit(40);

  const clipRows = await db
    .select({
      id: clips.id,
      title: clips.title,
      catchScore: clips.catchScore,
    })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(eq(projects.workspaceId, auth.workspace.id))
    .orderBy(desc(clips.createdAt))
    .limit(40);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Social Auto-Publisher &amp; Calendar</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Connect TikTok, YouTube Shorts, and Instagram Reels to publish or schedule clips—every publish trains your personalized AI Virality Reranker.
        </p>
      </div>

      <SocialPublisherClient
        initialAccounts={accounts}
        clips={clipRows}
        initialPosts={postRows.map((p) => ({
          ...p,
          scheduledFor: p.scheduledFor.toISOString(),
        }))}
      />
    </div>
  );
}
