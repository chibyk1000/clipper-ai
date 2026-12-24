import { notFound } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, campaigns, projects, clips } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { normalizeDraftPlan } from "@/lib/campaign-helpers";
import { CampaignWorkspaceClient } from "@/components/CampaignWorkspaceClient";

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const auth = await getAuthContext();
  if (!auth) return null;

  const { id } = await params;
  const { tab } = await searchParams;

  const [camp] = await db
    .select()
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.workspaceId, auth.workspace.id)))
    .limit(1);

  if (!camp) {
    notFound();
  }

  const campaignProjects = await db
    .select({
      id: projects.id,
      title: projects.title,
      sourceType: projects.sourceType,
      status: projects.status,
      progress: projects.progress,
      stageMessage: projects.stageMessage,
      durationSeconds: projects.durationSeconds,
      createdAt: projects.createdAt,
      clipCount: sql<number>`(SELECT COUNT(*)::int FROM ${clips} WHERE ${clips.projectId} = ${projects.id})`,
    })
    .from(projects)
    .where(
      and(
        eq(projects.workspaceId, auth.workspace.id),
        sql`${projects.settings}->>'campaignId' = ${camp.id}::text`
      )
    )
    .orderBy(desc(projects.createdAt))
    .limit(30);

  return (
    <CampaignWorkspaceClient
      initialTab={tab === "settings" ? "settings" : "clips"}
      initialCampaign={{
        id: camp.id,
        name: camp.name,
        requirementsText: camp.requirementsText,
        status: camp.status,
        aiModelUsed: camp.aiModelUsed,
        imageModelId: camp.imageModelId,
        draftPlan: normalizeDraftPlan(camp.draftPlan ?? {}, camp.name),
        generatedImageUrl: getMediaPublicUrl(camp.generatedImageR2Key),
        generatedThumbUrl: getMediaPublicUrl(camp.generatedThumbR2Key),
        errorMessage: camp.errorMessage,
        projectCount: campaignProjects.length,
        createdAt: camp.createdAt.toISOString(),
      }}
      initialProjects={campaignProjects.map((p) => ({
        id: p.id,
        title: p.title,
        sourceType: p.sourceType,
        status: p.status,
        progress: p.progress,
        stageMessage: p.stageMessage,
        durationSeconds: p.durationSeconds,
        clipCount: p.clipCount ?? 0,
        createdAt: p.createdAt.toISOString(),
      }))}
    />
  );
}
