import { desc, eq, isNull, or } from "drizzle-orm";
import { db, memeAssets } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { MemeLibraryClient } from "@/components/MemeLibraryClient";

export default async function MemesPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const rows = await db
    .select()
    .from(memeAssets)
    .where(or(isNull(memeAssets.workspaceId), eq(memeAssets.workspaceId, auth.workspace.id)))
    .orderBy(desc(memeAssets.createdAt));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">AI Meme Video Library</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Vector-indexed cutaway memes, green-screen overlays, and PiP reactions that the AI Meme Director automatically drops on comedic &amp; hype beats.
        </p>
      </div>

      <MemeLibraryClient
        initialMemes={rows.map((m) => ({
          id: m.id,
          title: m.title,
          category: m.category,
          insertMode: m.insertMode,
          durationMs: m.durationMs,
          tags: m.tags ?? [],
          videoUrl: getMediaPublicUrl(m.videoR2Key),
          thumbnailUrl: getMediaPublicUrl(m.thumbnailR2Key),
          isCustom: Boolean(m.workspaceId),
        }))}
      />
    </div>
  );
}
