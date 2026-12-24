"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Users,
  Cpu,
  Film,
  Sparkles,
  RefreshCw,
  Trash2,
  Plus,
  Search,
  CheckCircle2,
  AlertTriangle,
  Database,
} from "lucide-react";
import { formatSecondsAsMinutes } from "@clipper/shared";

interface AdminUserRow {
  userId: string;
  email: string;
  name: string;
  isAdmin: boolean;
  createdAt: string;
  workspaceId: string | null;
  workspaceName: string;
  planTier: string;
  creditBalanceSeconds: number;
  projectCount: number;
}

interface AdminJobRow {
  kind: "project" | "ai_generation" | "faceless_short";
  id: string;
  label: string;
  meta: string;
  workspaceName: string;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

interface AdminMemeRow {
  id: string;
  slug: string;
  title: string;
  category: string;
  insertMode: string;
  durationMs: number;
  isGlobal: boolean;
  createdAt: string;
}

interface AdminPanelClientProps {
  currentAdminId: string;
  stats: {
    users: number;
    workspaces: number;
    projects: number;
    clips: number;
    aiGenerations: number;
    facelessShorts: number;
  };
  infraStatus: {
    modalGpuConfigured: boolean;
    s3StorageActive: boolean;
    freeBetaMode: boolean;
  };
  users: AdminUserRow[];
  jobs: AdminJobRow[];
  memes: AdminMemeRow[];
}

export function AdminPanelClient({
  currentAdminId,
  stats,
  infraStatus,
  users,
  jobs,
  memes,
}: AdminPanelClientProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"users" | "jobs" | "memes">("users");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.email.toLowerCase().includes(q) ||
        u.name.toLowerCase().includes(q) ||
        u.workspaceName.toLowerCase().includes(q)
    );
  }, [users, search]);

  async function updateUser(
    userId: string,
    payload: {
      isAdmin?: boolean;
      planTier?: string;
      addMinutes?: number;
      setMinutes?: number;
    },
    successMsg: string
  ) {
    setBusyId(userId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Update failed");
      setNotice(successMsg);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteUser(user: AdminUserRow) {
    if (!confirm(`Delete user ${user.email} and their solo workspace? This cannot be undone.`)) {
      return;
    }
    setBusyId(user.userId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/users/${user.userId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Delete failed");
      setNotice(`Deleted ${user.email}`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  }

  async function retryJob(job: AdminJobRow) {
    setBusyId(job.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/jobs/retry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: job.kind, targetId: job.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Retry failed");
      setNotice(`Re-dispatched ${job.kind} (${job.id.slice(0, 8)}) to worker / Modal GPU.`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Retry failed");
    } finally {
      setBusyId(null);
    }
  }

  async function cancelJob(job: AdminJobRow) {
    setBusyId(job.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/jobs/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: job.kind, targetId: job.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Stop failed");
      setNotice(`Stopped ${job.kind} (${job.id.slice(0, 8)}).`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Stop failed");
    } finally {
      setBusyId(null);
    }
  }

  async function deleteMeme(meme: AdminMemeRow) {
    if (!confirm(`Delete meme "${meme.title}"?`)) return;
    setBusyId(meme.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/memes/${meme.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete meme");
      setNotice(`Deleted meme "${meme.title}"`);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#53FC18]/30 bg-[#53FC18]/10 px-3 py-1 text-xs font-semibold text-[#53FC18]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Super Admin Console
          </div>
          <h1 className="mt-2 font-display text-3xl font-medium tracking-tight text-white">
            Platform Control Center
          </h1>
          <p className="mt-1 text-sm text-[var(--soft)]">
            Manage all users, plans, credits, Modal GPU jobs, and global meme assets across Clipper AI.
          </p>
        </div>

        {/* Live Infra Status Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
              infraStatus.modalGpuConfigured
                ? "border-[#53FC18]/40 bg-[#53FC18]/10 text-[#53FC18]"
                : "border-amber-500/40 bg-amber-500/10 text-amber-300"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            {infraStatus.modalGpuConfigured ? "Modal GPU Connected" : "Local Worker Mode"}
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
              infraStatus.s3StorageActive
                ? "border-[#53FC18]/40 bg-[#53FC18]/10 text-[#53FC18]"
                : "border-zinc-700 bg-zinc-900 text-zinc-300"
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            {infraStatus.s3StorageActive ? "R2 / S3 Active" : "Local Disk Storage"}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-300">
            {infraStatus.freeBetaMode ? "Free Beta Mode" : "Stripe Live"}
          </span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Total Users", value: stats.users, sub: `${stats.workspaces} workspaces`, icon: Users },
          { label: "Clip Projects", value: stats.projects, sub: `${stats.clips} clips rendered`, icon: Film },
          {
            label: "AI Studio Media",
            value: stats.aiGenerations,
            sub: "FLUX.1 · Wan 2.2 · LTX",
            icon: Sparkles,
          },
          {
            label: "Faceless Shorts",
            value: stats.facelessShorts,
            sub: `${memes.length} memes in library`,
            icon: Cpu,
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-[16px] border border-[var(--line)] bg-[var(--card)] p-5"
            >
              <div className="flex items-center justify-between text-xs text-[var(--soft)]">
                <span>{card.label}</span>
                <Icon className="h-4 w-4 text-[#53FC18]" />
              </div>
              <div className="mt-2 font-display text-3xl font-medium tabular-nums text-white">
                {card.value}
              </div>
              <div className="mt-1 text-xs text-zinc-400">{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* Notifications */}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#53FC18]/40 bg-[#53FC18]/10 px-4 py-3 text-sm text-[#53FC18]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div className="flex items-center gap-2">
          {(
            [
              { id: "users", label: `Users & Credits (${users.length})` },
              { id: "jobs", label: `GPU Jobs (${jobs.length})` },
              { id: "memes", label: `Memes (${memes.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? "bg-white text-black"
                  : "border border-[var(--line)] text-zinc-300 hover:border-zinc-500 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => router.refresh()}
          className="cm-pill h-9 px-3.5 text-xs text-zinc-300"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* USERS TAB */}
      {tab === "users" && (
        <div className="space-y-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user email, name, or workspace..."
              className="w-full rounded-full border border-[var(--line)] bg-[var(--card)] py-2 pl-10 pr-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#53FC18]/60 focus:outline-none"
            />
          </div>

          <div className="overflow-x-auto rounded-[16px] border border-[var(--line)] bg-[var(--card)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--line)] text-xs uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Credits</th>
                  <th className="px-4 py-3">Projects</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {filteredUsers.map((u) => {
                  const isSelf = u.userId === currentAdminId;
                  const isBusy = busyId === u.userId;
                  return (
                    <tr key={u.userId} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3">
                        <div className="font-medium text-white">
                          {u.name}
                          {isSelf && (
                            <span className="ml-2 rounded bg-[#53FC18]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#53FC18]">
                              YOU
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-zinc-400">{u.email}</div>
                        <div className="text-[11px] text-zinc-500">{u.workspaceName}</div>
                      </td>

                      <td className="px-4 py-3">
                        <select
                          disabled={isBusy}
                          value={u.planTier}
                          onChange={(e) =>
                            updateUser(
                              u.userId,
                              { planTier: e.target.value },
                              `Updated ${u.email} plan to ${e.target.value}`
                            )
                          }
                          className="rounded-lg border border-[var(--line)] bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[#53FC18]/60 focus:outline-none"
                        >
                          <option value="free">Free</option>
                          <option value="starter">Starter</option>
                          <option value="streamer_pro">Streamer Pro</option>
                          <option value="agency">Agency</option>
                        </select>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-medium tabular-nums text-white">
                          {formatSecondsAsMinutes(u.creditBalanceSeconds)}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              updateUser(
                                u.userId,
                                { addMinutes: 120 },
                                `Added +120 mins to ${u.email}`
                              )
                            }
                            className="inline-flex items-center gap-0.5 rounded border border-[#53FC18]/40 bg-[#53FC18]/10 px-2 py-0.5 text-[11px] font-medium text-[#53FC18] hover:bg-[#53FC18]/20 disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            120m
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              updateUser(
                                u.userId,
                                { addMinutes: 1000 },
                                `Added +1,000 mins to ${u.email}`
                              )
                            }
                            className="inline-flex items-center gap-0.5 rounded border border-violet-500/40 bg-violet-500/10 px-2 py-0.5 text-[11px] font-medium text-violet-300 hover:bg-violet-500/20 disabled:opacity-50"
                          >
                            <Plus className="h-3 w-3" />
                            1000m
                          </button>
                        </div>
                      </td>

                      <td className="px-4 py-3 tabular-nums text-zinc-300">{u.projectCount}</td>

                      <td className="px-4 py-3">
                        <button
                          type="button"
                          disabled={isBusy || isSelf}
                          onClick={() =>
                            updateUser(
                              u.userId,
                              { isAdmin: !u.isAdmin },
                              `${!u.isAdmin ? "Granted" : "Revoked"} Super Admin for ${u.email}`
                            )
                          }
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                            u.isAdmin
                              ? "border border-[#53FC18]/40 bg-[#53FC18]/15 text-[#53FC18]"
                              : "border border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-white"
                          }`}
                        >
                          {u.isAdmin ? "Super Admin" : "User"}
                        </button>
                      </td>

                      <td className="px-4 py-3 text-right">
                        {!isSelf && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => deleteUser(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                            title="Delete user"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-sm text-zinc-500">
                      No matching users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* JOBS TAB */}
      {tab === "jobs" && (
        <div className="overflow-x-auto rounded-[16px] border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--line)] text-xs uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Workspace</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {jobs.map((job) => {
                const statusLower = job.status.toLowerCase();
                const isFailed = statusLower === "failed" || statusLower === "error";
                const isDone = statusLower === "completed" || statusLower === "ready";
                return (
                  <tr key={`${job.kind}-${job.id}`} className="hover:bg-white/[0.02]">
                    <td className="max-w-md px-4 py-3">
                      <div className="truncate font-medium text-white">{job.label}</div>
                      <div className="text-xs text-zinc-400">{job.meta}</div>
                      {job.errorMessage && (
                        <div className="mt-1 rounded bg-red-500/10 px-2 py-1 font-mono text-[11px] text-red-300">
                          {job.errorMessage}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-300">{job.workspaceName}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                          isDone
                            ? "bg-[#53FC18]/15 text-[#53FC18]"
                            : isFailed
                              ? "bg-red-500/15 text-red-300"
                              : "bg-violet-500/15 text-violet-300"
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-zinc-400">
                      {new Date(job.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {!isDone && !isFailed && (
                          <button
                            type="button"
                            disabled={busyId === job.id}
                            onClick={() => cancelJob(job)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                          >
                            Stop
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === job.id}
                          onClick={() => retryJob(job)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1.5 text-xs text-zinc-200 hover:border-[#53FC18]/50 hover:text-[#53FC18] disabled:opacity-50"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry GPU
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {jobs.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-zinc-500">
                    No jobs recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MEMES TAB */}
      {tab === "memes" && (
        <div className="overflow-x-auto rounded-[16px] border border-[var(--line)] bg-[var(--card)]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--line)] text-xs uppercase tracking-wider text-zinc-400">
              <tr>
                <th className="px-4 py-3">Meme</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Scope</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {memes.map((m) => (
                <tr key={m.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3">
                    <div className="font-medium text-white">{m.title}</div>
                    <div className="font-mono text-xs text-zinc-500">
                      {m.slug} · {(m.durationMs / 1000).toFixed(1)}s
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs capitalize text-zinc-300">{m.category}</td>
                  <td className="px-4 py-3 text-xs text-zinc-400">{m.insertMode}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        m.isGlobal
                          ? "bg-[#53FC18]/15 text-[#53FC18]"
                          : "bg-zinc-800 text-zinc-300"
                      }`}
                    >
                      {m.isGlobal ? "Global Starter" : "Workspace"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => deleteMeme(m)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1.5 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
