import { redirect } from "next/navigation";
import { desc, eq, sql } from "drizzle-orm";
import {
  db,
  users,
  workspaces,
  workspaceMembers,
  projects,
  clips,
  aiGenerations,
  facelessShorts,
  memeAssets,
} from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { TopNav } from "@/components/TopNav";
import { AdminPanelClient } from "@/components/AdminPanelClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const auth = await getAuthContext();
  if (!auth) {
    redirect("/login");
  }
  if (!auth.user.isAdmin) {
    redirect("/dashboard");
  }

  const [
    [userCountRow],
    [workspaceCountRow],
    [projectCountRow],
    [clipCountRow],
    [aiGenCountRow],
    [facelessCountRow],
    userRows,
    recentProjects,
    recentAiGens,
    recentFaceless,
    allMemes,
  ] = await Promise.all([
    db.select({ count: sql<number>`count(*)::int` }).from(users),
    db.select({ count: sql<number>`count(*)::int` }).from(workspaces),
    db.select({ count: sql<number>`count(*)::int` }).from(projects),
    db.select({ count: sql<number>`count(*)::int` }).from(clips),
    db.select({ count: sql<number>`count(*)::int` }).from(aiGenerations),
    db.select({ count: sql<number>`count(*)::int` }).from(facelessShorts),
    db
      .select({
        userId: users.id,
        email: users.email,
        name: users.name,
        isAdmin: users.isAdmin,
        createdAt: users.createdAt,
        workspaceId: workspaces.id,
        workspaceName: workspaces.name,
        planTier: workspaces.planTier,
        creditBalanceSeconds: workspaces.creditBalanceSeconds,
        projectCount: sql<number>`(SELECT count(*)::int FROM projects p WHERE p.workspace_id = ${workspaces.id})`,
      })
      .from(users)
      .leftJoin(workspaceMembers, eq(workspaceMembers.userId, users.id))
      .leftJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .orderBy(desc(users.createdAt))
      .limit(100),
    db
      .select({
        id: projects.id,
        title: projects.title,
        sourceType: projects.sourceType,
        status: projects.status,
        progress: projects.progress,
        errorMessage: projects.errorMessage,
        createdAt: projects.createdAt,
        workspaceName: workspaces.name,
      })
      .from(projects)
      .leftJoin(workspaces, eq(workspaces.id, projects.workspaceId))
      .orderBy(desc(projects.createdAt))
      .limit(25),
    db
      .select({
        id: aiGenerations.id,
        modelId: aiGenerations.modelId,
        kind: aiGenerations.kind,
        prompt: aiGenerations.prompt,
        status: aiGenerations.status,
        providerUsed: aiGenerations.providerUsed,
        errorMessage: aiGenerations.errorMessage,
        createdAt: aiGenerations.createdAt,
        workspaceName: workspaces.name,
      })
      .from(aiGenerations)
      .leftJoin(workspaces, eq(workspaces.id, aiGenerations.workspaceId))
      .orderBy(desc(aiGenerations.createdAt))
      .limit(25),
    db
      .select({
        id: facelessShorts.id,
        title: facelessShorts.title,
        videoModelId: facelessShorts.videoModelId,
        status: facelessShorts.status,
        progress: facelessShorts.progress,
        errorMessage: facelessShorts.errorMessage,
        createdAt: facelessShorts.createdAt,
        workspaceName: workspaces.name,
      })
      .from(facelessShorts)
      .leftJoin(workspaces, eq(workspaces.id, facelessShorts.workspaceId))
      .orderBy(desc(facelessShorts.createdAt))
      .limit(20),
    db
      .select({
        id: memeAssets.id,
        slug: memeAssets.slug,
        title: memeAssets.title,
        category: memeAssets.category,
        insertMode: memeAssets.insertMode,
        durationMs: memeAssets.durationMs,
        workspaceId: memeAssets.workspaceId,
        createdAt: memeAssets.createdAt,
      })
      .from(memeAssets)
      .orderBy(desc(memeAssets.createdAt))
      .limit(60),
  ]);

  // Deduplicate users who belong to multiple workspaces (keep first row)
  const seenUsers = new Set<string>();
  const uniqueUsers = userRows.filter((u) => {
    if (seenUsers.has(u.userId)) return false;
    seenUsers.add(u.userId);
    return true;
  });

  const infraStatus = {
    modalGpuConfigured: Boolean(process.env.MODAL_WORKER_WEBHOOK_URL?.trim()),
    s3StorageActive: (process.env.STORAGE_BACKEND ?? "local").toLowerCase() === "s3",
    freeBetaMode: !process.env.STRIPE_SECRET_KEY?.trim(),
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <TopNav
        userName={auth.user.name}
        workspaceName={auth.workspace.name}
        planTier={auth.workspace.planTier}
        creditBalanceSeconds={auth.workspace.creditBalanceSeconds}
        isAdmin={true}
      />
      <main className="mx-auto max-w-[1260px] px-6 py-10">
        <AdminPanelClient
          currentAdminId={auth.user.id}
          stats={{
            users: userCountRow?.count ?? 0,
            workspaces: workspaceCountRow?.count ?? 0,
            projects: projectCountRow?.count ?? 0,
            clips: clipCountRow?.count ?? 0,
            aiGenerations: aiGenCountRow?.count ?? 0,
            facelessShorts: facelessCountRow?.count ?? 0,
          }}
          infraStatus={infraStatus}
          users={uniqueUsers.map((u) => ({
            userId: u.userId,
            email: u.email,
            name: u.name,
            isAdmin: u.isAdmin,
            createdAt: u.createdAt.toISOString(),
            workspaceId: u.workspaceId,
            workspaceName: u.workspaceName ?? "No workspace",
            planTier: u.planTier ?? "free",
            creditBalanceSeconds: u.creditBalanceSeconds ?? 0,
            projectCount: u.projectCount ?? 0,
          }))}
          jobs={[
            ...recentProjects.map((p) => ({
              kind: "project" as const,
              id: p.id,
              label: p.title,
              meta: `${p.sourceType} · ${p.progress}%`,
              workspaceName: p.workspaceName ?? "Unknown",
              status: p.status,
              errorMessage: p.errorMessage,
              createdAt: p.createdAt.toISOString(),
            })),
            ...recentAiGens.map((g) => ({
              kind: "ai_generation" as const,
              id: g.id,
              label: g.prompt.slice(0, 80),
              meta: `${g.modelId} (${g.kind}) · ${g.providerUsed ?? "queued"}`,
              workspaceName: g.workspaceName ?? "Unknown",
              status: g.status,
              errorMessage: g.errorMessage,
              createdAt: g.createdAt.toISOString(),
            })),
            ...recentFaceless.map((f) => ({
              kind: "faceless_short" as const,
              id: f.id,
              label: f.title,
              meta: `Faceless · ${f.videoModelId} · ${f.progress}%`,
              workspaceName: f.workspaceName ?? "Unknown",
              status: f.status,
              errorMessage: f.errorMessage,
              createdAt: f.createdAt.toISOString(),
            })),
          ].sort((a, b) => b.createdAt.localeCompare(a.createdAt))}
          memes={allMemes.map((m) => ({
            id: m.id,
            slug: m.slug,
            title: m.title,
            category: m.category,
            insertMode: m.insertMode,
            durationMs: m.durationMs,
            isGlobal: m.workspaceId === null,
            createdAt: m.createdAt.toISOString(),
          }))}
        />
      </main>
    </div>
  );
}
