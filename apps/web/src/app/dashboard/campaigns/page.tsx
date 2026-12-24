import { desc, eq, sql } from "drizzle-orm";
import { db, campaigns, projects } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getMediaPublicUrl } from "@/lib/storage";
import { normalizeDraftPlan } from "@/lib/campaign-helpers";
import { CampaignsClient } from "@/components/CampaignsClient";

export default async function CampaignsPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const rows = await db
    .select({
      campaign: campaigns,
      projectCount: sql<number>`(SELECT count(*)::int FROM ${projects} p WHERE p.workspace_id = ${campaigns.workspaceId} AND p.settings->>'campaignId' = ${campaigns.id}::text)`,
    })
    .from(campaigns)
    .where(eq(campaigns.workspaceId, auth.workspace.id))
    .orderBy(desc(campaigns.createdAt))
    .limit(50);

  return (
    <CampaignsClient
      initialCampaigns={rows.map(({ campaign: c, projectCount }) => ({
        id: c.id,
        name: c.name,
        requirementsText: c.requirementsText,
        status: c.status,
        aiModelUsed: c.aiModelUsed,
        imageModelId: c.imageModelId,
        draftPlan: normalizeDraftPlan(c.draftPlan ?? {}, c.name),
        generatedImageUrl: getMediaPublicUrl(c.generatedImageR2Key),
        generatedThumbUrl: getMediaPublicUrl(c.generatedThumbR2Key),
        errorMessage: c.errorMessage,
        projectCount: projectCount ?? 0,
        createdAt: c.createdAt.toISOString(),
      }))}
    />
  );
}
