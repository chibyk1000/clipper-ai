import { notFound } from "next/navigation";
import Link from "next/link";
import { eq, sql } from "drizzle-orm";
import { Download, Flame, Scissors, SmilePlus, Eye } from "lucide-react";
import { db, clipShareLinks, clips, clipMemeInserts, memeAssets } from "@clipper/db";
import { getMediaPublicUrl } from "@/lib/storage";

export default async function PublicShareClipPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  const rows = await db
    .select({
      share: clipShareLinks,
      clip: clips,
    })
    .from(clipShareLinks)
    .innerJoin(clips, eq(clipShareLinks.clipId, clips.id))
    .where(eq(clipShareLinks.token, token))
    .limit(1);

  const row = rows[0];
  if (!row) notFound();

  await db
    .update(clipShareLinks)
    .set({ viewsCount: sql`${clipShareLinks.viewsCount} + 1` })
    .where(eq(clipShareLinks.id, row.share.id));

  const memes = await db
    .select({
      title: memeAssets.title,
      triggerMs: clipMemeInserts.triggerMs,
      insertMode: clipMemeInserts.insertMode,
    })
    .from(clipMemeInserts)
    .innerJoin(memeAssets, eq(clipMemeInserts.memeAssetId, memeAssets.id))
    .where(eq(clipMemeInserts.clipId, row.clip.id));

  const videoUrl = getMediaPublicUrl(row.clip.videoR2Key);
  const thumbUrl = getMediaPublicUrl(row.clip.thumbnailR2Key);

  return (
    <div className="min-h-screen bg-zinc-950 px-4 py-10 text-zinc-100">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#53FC18] text-zinc-950">
              <Scissors className="h-4 w-4 stroke-[2.5]" />
            </span>
            <span>
              Clipper<span className="text-[#53FC18]">AI</span> Review
            </span>
          </Link>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
            <Eye className="h-3.5 w-3.5" /> {row.share.viewsCount + 1} views
          </span>
        </div>

        <div className="grid gap-6 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 md:grid-cols-[290px_1fr]">
          <div className="mx-auto aspect-[9/16] w-full max-w-[290px] overflow-hidden rounded-xl border border-zinc-800 bg-black">
            {videoUrl ? (
              <video
                src={videoUrl}
                poster={thumbUrl ?? undefined}
                controls
                playsInline
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                Preview unavailable
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between space-y-5">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#53FC18]/15 px-3 py-1 text-xs font-bold text-[#53FC18]">
                <Flame className="h-3.5 w-3.5" /> High-Catching Score: {row.clip.catchScore}/100
              </div>
              <h1 className="mt-3 text-2xl font-bold text-white">{row.clip.title}</h1>
              {row.clip.hookSummary && (
                <p className="mt-2 text-sm text-zinc-400">{row.clip.hookSummary}</p>
              )}

              {memes.length > 0 && (
                <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-violet-300">
                    <SmilePlus className="h-4 w-4" /> AI Meme Inserts ({memes.length})
                  </div>
                  <div className="space-y-1.5 text-xs text-zinc-300">
                    {memes.map((m, i) => (
                      <div key={i}>
                        • <strong>{m.title}</strong> @ {(m.triggerMs / 1000).toFixed(1)}s (
                        {m.insertMode.replace("_", " ")})
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {row.share.allowDownload && videoUrl && (
              <a
                href={videoUrl}
                download={`${row.clip.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.mp4`}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#53FC18] px-5 py-3 text-sm font-bold text-zinc-950 transition hover:brightness-110"
              >
                <Download className="h-4 w-4" /> Download Final 9:16 MP4
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
