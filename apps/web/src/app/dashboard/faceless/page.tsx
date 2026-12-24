import { desc, eq } from "drizzle-orm";
import { db, facelessShorts } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { FacelessStudioClient } from "@/components/FacelessStudioClient";

export default async function FacelessPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const rows = await db
    .select()
    .from(facelessShorts)
    .where(eq(facelessShorts.workspaceId, auth.workspace.id))
    .orderBy(desc(facelessShorts.createdAt))
    .limit(30);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Faceless Shorts Studio</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Turn any topic or script into complete faceless vertical videos—AI scriptwriting, open-source <strong>Kokoro-82M</strong> neural voiceovers, <strong>FLUX.1 [schnell]</strong> + <strong>Wan 2.2 / LTX-Video</strong> visuals, and animated captions.
        </p>
      </div>

      <FacelessStudioClient
        initialShorts={rows.map((s) => ({
          id: s.id,
          title: s.title,
          template: s.template,
          topicOrScript: s.topicOrScript,
          generatedScript: s.generatedScript,
          videoModelId: s.videoModelId,
          voicePreset: s.voicePreset,
          captionPreset: s.captionPreset,
          durationSeconds: s.durationSeconds,
          videoUrl: getMediaPublicUrl(s.videoR2Key),
          thumbnailUrl: getMediaPublicUrl(s.thumbnailR2Key),
          status: s.status,
          progress: s.progress,
          stageMessage: s.stageMessage,
          errorMessage: s.errorMessage,
        }))}
      />
    </div>
  );
}
