import { desc, eq, sql } from "drizzle-orm";
import {
  Activity,
  Flame,
  SmilePlus,
  CheckCircle2,
  AlertCircle,
  Brain,
  DollarSign,
} from "lucide-react";
import {
  db,
  projects,
  clips,
  pipelineJobs,
  clipMemeInserts,
  memeAssets,
  clipFeedbackEvents,
  scheduledPosts,
} from "@clipper/db";
import { getAuthContext } from "@/lib/auth";

export default async function AnalyticsPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const wid = auth.workspace.id;

  const [projStats] = await db
    .select({
      total: sql<number>`COUNT(*)::int`,
      completed: sql<number>`COUNT(*) FILTER (WHERE ${projects.status} = 'COMPLETED')::int`,
      failed: sql<number>`COUNT(*) FILTER (WHERE ${projects.status} = 'FAILED')::int`,
      totalDurationSec: sql<number>`COALESCE(SUM(${projects.durationSeconds}), 0)::int`,
    })
    .from(projects)
    .where(eq(projects.workspaceId, wid));

  const [clipStats] = await db
    .select({
      totalClips: sql<number>`COUNT(*)::int`,
      avgCatchScore: sql<number>`COALESCE(ROUND(AVG(${clips.catchScore})), 0)::int`,
    })
    .from(clips)
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(eq(projects.workspaceId, wid));

  const [memeCountRow] = await db
    .select({ totalInserts: sql<number>`COUNT(*)::int` })
    .from(clipMemeInserts)
    .innerJoin(clips, eq(clipMemeInserts.clipId, clips.id))
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(eq(projects.workspaceId, wid));

  const topCategories = await db
    .select({
      category: memeAssets.category,
      uses: sql<number>`COUNT(*)::int`,
    })
    .from(clipMemeInserts)
    .innerJoin(memeAssets, eq(clipMemeInserts.memeAssetId, memeAssets.id))
    .innerJoin(clips, eq(clipMemeInserts.clipId, clips.id))
    .innerJoin(projects, eq(clips.projectId, projects.id))
    .where(eq(projects.workspaceId, wid))
    .groupBy(memeAssets.category)
    .orderBy(desc(sql`COUNT(*)`))
    .limit(6);

  const [fbRow] = await db
    .select({ signals: sql<number>`COUNT(*)::int` })
    .from(clipFeedbackEvents)
    .where(eq(clipFeedbackEvents.workspaceId, wid));

  const [postRow] = await db
    .select({ published: sql<number>`COUNT(*) FILTER (WHERE ${scheduledPosts.status} = 'published')::int` })
    .from(scheduledPosts)
    .where(eq(scheduledPosts.workspaceId, wid));

  const recentJobs = await db
    .select({
      id: pipelineJobs.id,
      jobType: pipelineJobs.jobType,
      status: pipelineJobs.status,
      attempts: pipelineJobs.attempts,
      errorMessage: pipelineJobs.errorMessage,
      createdAt: pipelineJobs.createdAt,
      projectTitle: projects.title,
    })
    .from(pipelineJobs)
    .innerJoin(projects, eq(pipelineJobs.projectId, projects.id))
    .where(eq(projects.workspaceId, wid))
    .orderBy(desc(pipelineJobs.createdAt))
    .limit(15);

  const totalDone = (projStats?.completed ?? 0) + (projStats?.failed ?? 0);
  const successRate =
    totalDone > 0 ? Math.round(((projStats?.completed ?? 0) / totalDone) * 100) : 100;
  const processedHours = (projStats?.totalDurationSec ?? 0) / 3600;
  const estimatedCogsUsd = (processedHours * 0.45).toFixed(2);

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-white">Pipeline Observability &amp; Analytics</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Monitor AI job success rates, estimated media COGS, meme engagement mix, and personalized Virality Reranker signals.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: "Clips Generated",
            value: String(clipStats?.totalClips ?? 0),
            sub: `Avg Catch Score: ${clipStats?.avgCatchScore ?? 0}/100`,
            icon: Flame,
          },
          {
            label: "Pipeline Success Rate",
            value: `${successRate}%`,
            sub: `${projStats?.completed ?? 0} succeeded · ${projStats?.failed ?? 0} failed`,
            icon: Activity,
          },
          {
            label: "AI Memes Composited",
            value: String(memeCountRow?.totalInserts ?? 0),
            sub: `${postRow?.published ?? 0} clips published to socials`,
            icon: SmilePlus,
          },
          {
            label: "Est. Media COGS",
            value: `$${estimatedCogsUsd}`,
            sub: `${((projStats?.totalDurationSec ?? 0) / 60).toFixed(1)} mins processed`,
            icon: DollarSign,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5"
          >
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{kpi.label}</span>
              <kpi.icon className="h-4 w-4 text-[#53FC18]" />
            </div>
            <div className="mt-2 text-3xl font-extrabold text-white">{kpi.value}</div>
            <div className="mt-1 text-[11px] text-zinc-500">{kpi.sub}</div>
          </div>
        ))}
      </div>

      {/* Reranker Status + Top Meme Categories */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Brain className="h-4 w-4 text-violet-400" />
            Custom AI Virality Reranker
          </div>
          <p className="text-xs leading-relaxed text-zinc-400">
            Every clip download, approval, and social publish feeds your workspace&apos;s personalized
            ridge-regularized reranker (`reranker.py`), automatically adapting weights across Hook
            Narrative, Audio Hype, Visual Action, and Chat Velocity.
          </p>
          <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-xs">
            <span className="text-zinc-400">Training Signals Collected</span>
            <span className="font-bold text-[#53FC18]">
              {fbRow?.signals ?? 0} {(fbRow?.signals ?? 0) >= 2 ? "(Active)" : "(Needs ≥ 2 exports/publishes)"}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
          <div className="text-sm font-bold text-white">Top AI Meme Categories Used</div>
          {topCategories.length === 0 ? (
            <p className="text-xs text-zinc-500">Generate clips with memes enabled to see breakdown.</p>
          ) : (
            <div className="space-y-2.5">
              {topCategories.map((cat) => (
                <div key={cat.category} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="capitalize text-zinc-200">{cat.category}</span>
                    <span className="font-mono text-zinc-400">{cat.uses} uses</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#53FC18] to-violet-400"
                      style={{
                        width: `${Math.min(100, Math.round((cat.uses / Math.max(1, topCategories[0].uses)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pipeline Job Queue Health */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">Recent Pipeline Jobs (Queue Health)</h2>
          <a
            href="/api/health"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold text-[#53FC18] hover:underline"
          >
            /api/health JSON →
          </a>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-zinc-400">
              <tr>
                <th className="py-2 pr-4">Project</th>
                <th className="py-2 pr-4">Job Type</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4">Attempts</th>
                <th className="py-2">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {recentJobs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-zinc-500">
                    No pipeline jobs executed yet.
                  </td>
                </tr>
              ) : (
                recentJobs.map((j) => (
                  <tr key={j.id}>
                    <td className="py-2.5 pr-4 font-medium text-zinc-200">{j.projectTitle}</td>
                    <td className="py-2.5 pr-4 font-mono text-zinc-400">{j.jobType}</td>
                    <td className="py-2.5 pr-4">
                      <span
                        className={`inline-flex items-center gap-1 font-semibold ${
                          j.status === "completed"
                            ? "text-[#53FC18]"
                            : j.status === "failed"
                            ? "text-rose-400"
                            : "text-amber-300"
                        }`}
                      >
                        {j.status === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : j.status === "failed" ? (
                          <AlertCircle className="h-3.5 w-3.5" />
                        ) : null}
                        {j.status}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-zinc-400">{j.attempts}</td>
                    <td className="py-2.5 text-zinc-500">
                      {new Date(j.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
