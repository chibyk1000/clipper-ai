import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import {
  Clock,
  ArrowUpRight,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Film,
  Sparkles,
  Clapperboard,
  Laugh,
  Palette,
  Zap,
  FolderKanban,
  Megaphone,
} from "lucide-react";
import { db, projects, clips, aiGenerations, facelessShorts, campaigns } from "@clipper/db";
import { formatSecondsAsMinutes } from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import { CreateProjectForm } from "@/components/CreateProjectForm";
import { StopProjectButton } from "@/components/StopProjectButton";
import { DeleteProjectButton } from "@/components/DeleteProjectButton";

export default async function DashboardHomePage({
  searchParams,
}: {
  searchParams: Promise<{ campaign?: string }>;
}) {
  const auth = await getAuthContext();
  if (!auth) return null;

  const { campaign: preselectedCampaign } = await searchParams;

  const [projectRows, [clipCountRow], [aiGenCountRow], [facelessCountRow], campaignRows] =
    await Promise.all([
    db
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
      .where(eq(projects.workspaceId, auth.workspace.id))
      .orderBy(desc(projects.createdAt))
      .limit(20),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(clips)
      .innerJoin(projects, eq(clips.projectId, projects.id))
      .where(eq(projects.workspaceId, auth.workspace.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(aiGenerations)
      .where(eq(aiGenerations.workspaceId, auth.workspace.id)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(facelessShorts)
      .where(eq(facelessShorts.workspaceId, auth.workspace.id)),
    db
      .select({
        id: campaigns.id,
        name: campaigns.name,
        draftPlan: campaigns.draftPlan,
      })
      .from(campaigns)
      .where(eq(campaigns.workspaceId, auth.workspace.id))
      .orderBy(desc(campaigns.createdAt))
      .limit(30),
  ]);

  const totalClips = clipCountRow?.count ?? 0;
  const totalAiMedia = (aiGenCountRow?.count ?? 0) + (facelessCountRow?.count ?? 0);

  return (
    <div className="space-y-6">
      {/* Greeting Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Welcome back, {auth.user.name.split(" ")[0]}
          </h1>
          <p className="mt-0.5 text-sm text-[var(--soft)]">
            Clip VODs, insert beat-synced memes, and generate open-source AI shorts from one studio.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/dashboard/faceless"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-[#53FC18]/50 hover:text-white"
          >
            <Clapperboard className="h-3.5 w-3.5 text-[#53FC18]" />
            New Faceless Short
          </Link>
          <Link
            href="/dashboard/ai-studio"
            className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3.5 py-2 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/20"
          >
            <Sparkles className="h-3.5 w-3.5 text-violet-400" />
            Open AI Studio
          </Link>
        </div>
      </div>

      {/* 4 KPI Stat Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: "Clip Projects",
            value: projectRows.length,
            sub: "VOD & uploaded sources",
            icon: FolderKanban,
            accent: "text-[#53FC18]",
          },
          {
            label: "Rendered Clips",
            value: totalClips,
            sub: "9:16 vertical shorts ready",
            icon: Film,
            accent: "text-[#53FC18]",
          },
          {
            label: "AI Creations",
            value: totalAiMedia,
            sub: "FLUX.1 · Wan 2.2 · Faceless",
            icon: Sparkles,
            accent: "text-violet-400",
          },
          {
            label: "Credits Remaining",
            value: formatSecondsAsMinutes(auth.workspace.creditBalanceSeconds),
            sub: `${auth.workspace.planTier.replace("_", " ")} plan`,
            icon: Zap,
            accent: "text-[#53FC18]",
          },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="rounded-[16px] border border-[var(--line)] bg-[var(--card)] p-4 transition hover:border-white/15"
            >
              <div className="flex items-center justify-between text-xs font-medium text-[var(--soft)]">
                <span>{stat.label}</span>
                <Icon className={`h-4 w-4 ${stat.accent}`} />
              </div>
              <div className="mt-2 font-display text-2xl font-semibold tabular-nums text-white">
                {stat.value}
              </div>
              <div className="mt-0.5 text-xs capitalize text-zinc-500">{stat.sub}</div>
            </div>
          );
        })}
      </div>

      {/* 2-Column Main Workspace Grid */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Primary Quick Clipper */}
        <div className="xl:col-span-8">
          <CreateProjectForm
            campaigns={campaignRows.map((c) => ({
              id: c.id,
              name: c.name,
              badgeText: c.draftPlan?.badgeText,
              recommendedMinSeconds: c.draftPlan?.recommendedMinSeconds,
              recommendedMaxSeconds: c.draftPlan?.recommendedMaxSeconds,
              recommendedLayoutMode: c.draftPlan?.recommendedLayoutMode,
              recommendedMemeIntensity: c.draftPlan?.recommendedMemeIntensity,
            }))}
            defaultCampaignId={
              preselectedCampaign && campaignRows.some((c) => c.id === preselectedCampaign)
                ? preselectedCampaign
                : ""
            }
          />
        </div>

        {/* Right Quick-Launch Studio Tools */}
        <div className="flex flex-col gap-3 xl:col-span-4">
          <div className="rounded-[18px] border border-[var(--line)] bg-[var(--card)] p-4">
            <h2 className="font-display text-sm font-semibold text-white">Studio Tools</h2>
            <p className="mt-0.5 text-xs text-[var(--soft)]">
              Open-source models running on Modal Serverless GPU
            </p>

            <div className="mt-3 space-y-2">
              {[
                {
                  href: "/dashboard/campaigns",
                  title: "AI Campaigns (Optional)",
                  desc: "Paste brief → auto hooks, CTAs & promo cards",
                  icon: Megaphone,
                  color: "text-[#53FC18] bg-[#53FC18]/10",
                },
                {
                  href: "/dashboard/ai-studio",
                  title: "AI Video & Image Studio",
                  desc: "FLUX.1 [schnell], Wan 2.2 & LTX-Video",
                  icon: Sparkles,
                  color: "text-violet-400 bg-violet-500/10",
                },
                {
                  href: "/dashboard/faceless",
                  title: "Faceless Shorts Generator",
                  desc: "Script + Kokoro-82M voice + captions",
                  icon: Clapperboard,
                  color: "text-[#53FC18] bg-[#53FC18]/10",
                },
                {
                  href: "/dashboard/memes",
                  title: "AI Meme Library",
                  desc: "Manage cutaways & green-screen reactions",
                  icon: Laugh,
                  color: "text-amber-300 bg-amber-500/10",
                },
                {
                  href: "/dashboard/brand-kits",
                  title: "Brand Kits & Watermarks",
                  desc: "Save colors, fonts & caption presets",
                  icon: Palette,
                  color: "text-sky-300 bg-sky-500/10",
                },
              ].map((tool) => {
                const Icon = tool.icon;
                return (
                  <Link
                    key={tool.href}
                    href={tool.href}
                    className="group flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 transition hover:border-[#53FC18]/40 hover:bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${tool.color}`}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white group-hover:text-[#53FC18]">
                          {tool.title}
                        </div>
                        <div className="truncate text-[11px] text-zinc-400">{tool.desc}</div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-zinc-500 transition group-hover:text-[#53FC18]" />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Projects Table Card */}
      <section className="overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--card)]">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-white">Recent Projects</h2>
            <p className="text-xs text-[var(--soft)]">
              Click any project to review clips, tweak AI memes, or open the timeline studio.
            </p>
          </div>
          <span className="rounded-full border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-xs font-medium tabular-nums text-zinc-300">
            {projectRows.length} total
          </span>
        </div>

        {projectRows.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-zinc-300">No clipping projects yet</p>
            <p className="mt-1 text-xs text-[var(--soft)]">
              Drop a video above, paste a Kick/Twitch/YouTube link, or click &ldquo;1-Click Kick Demo&rdquo;.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--line)] bg-white/[0.015] text-[11px] uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-5 py-3">Project</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Duration / Progress</th>
                  <th className="px-5 py-3 text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {projectRows.map((p) => {
                  const isDone = p.status === "COMPLETED";
                  const isFailed = p.status === "FAILED";
                  return (
                    <tr key={p.id} className="group transition hover:bg-white/[0.02]">
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/dashboard/projects/${p.id}`}
                          className="font-medium text-white group-hover:text-[#53FC18]"
                        >
                          {p.title}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {new Date(p.createdAt).toLocaleString()}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-300">
                          {p.sourceType.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5 text-xs">
                          {isDone ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#53FC18]" />
                          ) : isFailed ? (
                            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          ) : (
                            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-400" />
                          )}
                          <span className={isFailed ? "text-rose-300" : "text-zinc-200"}>
                            {isDone ? `${p.clipCount} clips ready` : p.stageMessage || p.status}
                          </span>
                        </div>
                        {!isDone && !isFailed && (
                          <div className="mt-1.5 h-1 w-36 overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full rounded-full bg-[#53FC18]"
                              style={{ width: `${Math.max(8, p.progress)}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs tabular-nums text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {p.durationSeconds ? `${p.durationSeconds}s` : `${p.progress}%`}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-2">
                          {!isDone && !isFailed && <StopProjectButton projectId={p.id} />}
                          <Link
                            href={`/dashboard/projects/${p.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-[#53FC18]/50 hover:text-[#53FC18]"
                          >
                            View
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                          <DeleteProjectButton projectId={p.id} projectTitle={p.title} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
