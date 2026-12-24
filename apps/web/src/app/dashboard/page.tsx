import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { Clock, ArrowUpRight, AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { db, projects, clips } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { CreateProjectForm } from "@/components/CreateProjectForm";

export default async function DashboardHomePage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const projectRows = await db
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
    .limit(20);

  return (
    <div className="space-y-12">
      <CreateProjectForm />

      <section className="space-y-5">
        <div className="flex items-end justify-between border-b border-[var(--line)] pb-3">
          <div>
            <h2 className="font-display text-[28px] font-light tracking-tight text-white">
              Recent projects
            </h2>
            <p className="text-sm text-[var(--soft)]">
              Click any project to watch generated clips, edit memes, or open the full studio.
            </p>
          </div>
          <span className="text-xs font-medium tabular-nums text-[var(--soft)]">
            {projectRows.length} total
          </span>
        </div>

        {projectRows.length === 0 ? (
          <div className="rounded-[20px] border border-dashed border-[var(--line)] bg-[var(--card)]/40 p-12 text-center">
            <p className="text-sm font-medium text-zinc-300">No clipping projects yet</p>
            <p className="mt-1 text-xs text-[var(--soft)]">
              Drop a video above, paste a Kick/Twitch/YouTube link, or click &ldquo;Run 1-click Kick stream demo&rdquo;.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {projectRows.map((p) => {
              const isDone = p.status === "COMPLETED";
              const isFailed = p.status === "FAILED";
              return (
                <Link
                  key={p.id}
                  href={`/dashboard/projects/${p.id}`}
                  className="cm-spot group flex flex-col justify-between rounded-[18px] border border-[var(--line)] bg-[var(--card)] p-5 transition-transform duration-300 hover:-translate-y-1"
                >
                  <div className="relative z-10 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-block rounded-full border border-[var(--line)] bg-[var(--bg)] px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-300">
                        {p.sourceType.replace("_", " ")}
                      </span>
                      <h3 className="mt-2.5 truncate font-display text-[17.5px] font-medium text-white group-hover:text-[#53FC18]">
                        {p.title}
                      </h3>
                    </div>
                    <ArrowUpRight className="h-4 w-4 shrink-0 text-[var(--soft)] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#53FC18]" />
                  </div>

                  <div className="relative z-10 mt-5 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5">
                      {isDone ? (
                        <CheckCircle2 className="h-4 w-4 text-[#53FC18]" />
                      ) : isFailed ? (
                        <AlertCircle className="h-4 w-4 text-rose-400" />
                      ) : (
                        <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
                      )}
                      <span className={isFailed ? "text-rose-300" : "text-zinc-300"}>
                        {isDone ? `${p.clipCount} clips ready` : p.stageMessage || p.status}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 tabular-nums text-[var(--soft)]">
                      <Clock className="h-3.5 w-3.5" />
                      {p.durationSeconds ? `${p.durationSeconds}s` : `${p.progress}%`}
                    </span>
                  </div>

                  {!isDone && !isFailed && (
                    <div className="relative z-10 mt-3 h-[3px] overflow-hidden rounded-full bg-[var(--line)]">
                      <div
                        className="h-full rounded-full bg-[#53FC18] transition-all"
                        style={{ width: `${Math.max(8, p.progress)}%` }}
                      />
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
