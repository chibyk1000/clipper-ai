import { desc, eq } from "drizzle-orm";
import { db, aiGenerations } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { AiStudioClient } from "@/components/AiStudioClient";

export default async function AiStudioPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const rows = await db
    .select()
    .from(aiGenerations)
    .where(eq(aiGenerations.workspaceId, auth.workspace.id))
    .orderBy(desc(aiGenerations.createdAt))
    .limit(40);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">AI Video &amp; Image Studio</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Self-hosted open-source creative hub: generate artwork with <strong>FLUX.1 [schnell]</strong>, animate vertical shorts with <strong>Wan 2.2 (5B)</strong> and <strong>LTX-Video</strong>, and drop them straight into your Meme Library.
        </p>
      </div>

      <AiStudioClient
        initialGenerations={rows.map((g) => ({
          id: g.id,
          modelId: g.modelId,
          kind: g.kind,
          prompt: g.prompt,
          resolution: g.resolution,
          aspectRatio: g.aspectRatio,
          durationSeconds: g.durationSeconds,
          outputR2Key: g.outputR2Key,
          outputUrl: getMediaPublicUrl(g.outputR2Key),
          thumbnailUrl: getMediaPublicUrl(g.thumbnailR2Key),
          providerUsed: g.providerUsed,
          creditCost: g.creditCost,
          status: g.status,
          errorMessage: g.errorMessage,
          createdAt: g.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
