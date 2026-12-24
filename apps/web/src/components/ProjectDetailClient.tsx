"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  RefreshCw,
  Check,
  Flame,
  AlertCircle,
  Square,
  Loader2,
  Sparkles,
  Scissors,
  Play,
  SlidersHorizontal,
  Trash2,
  Search,
  Clock,
  X,
} from "lucide-react";
import { PIPELINE_STAGES } from "@clipper/shared";
import {
  ClipStudioCard,
  type ClipItem,
  type MemeAssetOption,
} from "@/components/ClipStudioCard";
import { DeleteProjectButton } from "@/components/DeleteProjectButton";

interface ProjectDetailPayload {
  project: {
    id: string;
    title: string;
    sourceType: string;
    sourceUrl: string | null;
    durationSeconds: number | null;
    status: string;
    progress: number;
    stageMessage: string | null;
    errorMessage: string | null;
  };
  hypeEvents: Array<{
    id: string;
    timestampMs: number;
    audioHypeScore: number;
    visualActionScore: number;
    triggerReason: string;
    promotedToClip: boolean;
  }>;
  clips: ClipItem[];
}

function fmtTs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function parseTimeInput(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^\d+(\.\d+)?$/.test(clean)) return Number(clean);
  const parts = clean.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

export function ProjectDetailClient({
  projectId,
  initialData,
  availableMemes,
}: {
  projectId: string;
  initialData: ProjectDetailPayload;
  availableMemes: MemeAssetOption[];
}) {
  const [data, setData] = useState<ProjectDetailPayload>(initialData);
  const [sortBy, setSortBy] = useState<"score" | "time">("score");
  const [stopping, setStopping] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [renderingIds, setRenderingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [candidateSearch, setCandidateSearch] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Custom clip drawer state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customStart, setCustomStart] = useState("0:00");
  const [customEnd, setCustomEnd] = useState("0:45");
  const [customTitle, setCustomTitle] = useState("");
  const [creatingCustom, setCreatingCustom] = useState(false);

  async function handleDiscoverMoreClips() {
    setDiscovering(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/discover-clips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxNewClips: 18 }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice(json.error ?? "Could not scan for more clips.");
        return;
      }
      setNotice(json.message ?? "Updated detected moments.");
      await fetchLatest();
    } finally {
      setDiscovering(false);
    }
  }

  async function handleRenderCandidate(clipId: string) {
    setRenderingIds((prev) => ({ ...prev, [clipId]: true }));
    setNotice(null);
    try {
      const res = await fetch(`/api/clips/${clipId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ triggerRerender: true }),
      });
      if (!res.ok) {
        const json = await res.json();
        setNotice(json.error ?? "Failed to queue clip render.");
        return;
      }
      setData((prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.id === clipId ? { ...c, renderStatus: "rendering" } : c
        ),
      }));
      setNotice("Queued clip render on Modal — it will appear in Rendered Clips once ready.");
    } finally {
      setRenderingIds((prev) => ({ ...prev, [clipId]: false }));
    }
  }

  async function handleDeleteCandidate(clipId: string) {
    setDeletingIds((prev) => ({ ...prev, [clipId]: true }));
    try {
      const res = await fetch(`/api/clips/${clipId}`, { method: "DELETE" });
      if (res.ok) {
        setData((prev) => ({
          ...prev,
          clips: prev.clips.filter((c) => c.id !== clipId),
        }));
      }
    } finally {
      setDeletingIds((prev) => ({ ...prev, [clipId]: false }));
    }
  }

  async function handleCreateCustomClip(e: React.FormEvent) {
    e.preventDefault();
    const s = parseTimeInput(customStart);
    const end = parseTimeInput(customEnd);
    if (s === null || end === null || end <= s) {
      setNotice("Enter valid start and end times (e.g. 12:30 to 13:45).");
      return;
    }
    if (end - s > 180) {
      setNotice("Custom clip length cannot exceed 3 minutes (180s).");
      return;
    }
    setCreatingCustom(true);
    setNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/clips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startSec: s,
          endSec: end,
          title: customTitle.trim() || undefined,
          renderNow: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNotice(json.error ?? "Could not create custom clip.");
        return;
      }
      setShowCustomForm(false);
      setCustomTitle("");
      setNotice("Custom clip queued for rendering on Modal.");
      await fetchLatest();
    } finally {
      setCreatingCustom(false);
    }
  }

  function openCustomAtSpike(timestampMs: number) {
    const durSec = Math.max(30, data.project.durationSeconds ?? 180);
    const centerS = Math.floor(timestampMs / 1000);
    const s = Math.max(0, centerS - 10);
    const e = Math.min(durSec, s + 45);
    setCustomStart(fmtTs(s * 1000));
    setCustomEnd(fmtTs(e * 1000));
    setShowCustomForm(true);
  }

  async function handleStopProject() {
    setStopping(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/cancel`, { method: "POST" });
      if (res.ok) {
        setData((prev) => ({
          ...prev,
          project: {
            ...prev.project,
            status: "FAILED",
            stageMessage: "Stopped by user",
            errorMessage: "Stopped by user",
          },
        }));
      }
    } finally {
      setStopping(false);
    }
  }

  const fetchLatest = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
    if (res.ok) {
      const json = (await res.json()) as ProjectDetailPayload;
      setData(json);
    }
  }, [projectId]);

  useEffect(() => {
    const status = data.project.status;
    const anyRendering = data.clips.some((c) => c.renderStatus === "rendering");
    if ((status === "COMPLETED" || status === "FAILED") && !anyRendering) {
      return;
    }

    if (status !== "COMPLETED" && status !== "FAILED") {
      const es = new EventSource(`/api/projects/${projectId}/events`);
      es.onmessage = (ev) => {
        try {
          const update = JSON.parse(ev.data);
          setData((prev) => ({
            ...prev,
            project: {
              ...prev.project,
              status: update.status ?? prev.project.status,
              progress: update.progress ?? prev.project.progress,
              stageMessage: update.stageMessage ?? prev.project.stageMessage,
              errorMessage: update.errorMessage ?? prev.project.errorMessage,
            },
          }));
          if (update.status === "COMPLETED" || update.status === "FAILED") {
            es.close();
            fetchLatest();
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => es.close();
      return () => es.close();
    }

    const timer = setInterval(fetchLatest, 2500);
    return () => clearInterval(timer);
  }, [data.project.status, data.clips, projectId, fetchLatest]);

  const { project, clips, hypeEvents } = data;
  const isDone = project.status === "COMPLETED";
  const isFailed = project.status === "FAILED";

  const { renderedClips, candidateClips } = useMemo(() => {
    const rendered: ClipItem[] = [];
    const candidates: ClipItem[] = [];
    for (const c of clips) {
      if (c.renderStatus === "candidate") candidates.push(c);
      else rendered.push(c);
    }
    const cmp =
      sortBy === "time"
        ? (a: ClipItem, b: ClipItem) => a.startMs - b.startMs
        : (a: ClipItem, b: ClipItem) => b.catchScore - a.catchScore;
    rendered.sort(cmp);
    candidates.sort(cmp);
    return { renderedClips: rendered, candidateClips: candidates };
  }, [clips, sortBy]);

  const filteredCandidates = useMemo(() => {
    const q = candidateSearch.trim().toLowerCase();
    if (!q) return candidateClips;
    return candidateClips.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.transcriptPreview ?? "").toLowerCase().includes(q) ||
        (c.hookSummary ?? "").toLowerCase().includes(q)
    );
  }, [candidateClips, candidateSearch]);

  const visibleStages = PIPELINE_STAGES.filter(
    (s) => s.key !== "QUEUED" && s.key !== "FETCH_SEGMENTS"
  );

  // ClipMint-style centered vertical connected stepper while working!
  if (!isDone && !isFailed) {
    return (
      <section className="py-10">
        <div className="mx-auto max-w-[600px] rounded-[20px] border border-[var(--line)] bg-[var(--card)] p-8 shadow-2xl">
          <Link
            href="/dashboard"
            className="mb-4 inline-flex items-center gap-1.5 text-xs text-[var(--soft)] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Projects
          </Link>
          <h1 className="font-display text-[30px] font-normal tracking-tight text-white">
            Working on your video
          </h1>
          <p className="mt-1.5 text-sm text-[var(--soft)]">
            {project.stageMessage || "Running AI transcription, high-catching scoring, meme matching, and FFmpeg compositing…"}
          </p>

          <div className="mt-7">
            {visibleStages.map((stage, idx) => {
              const isStageDone = project.progress >= stage.progress;
              const prevProgress = idx === 0 ? 0 : visibleStages[idx - 1].progress;
              const isStageActive =
                !isStageDone && project.progress >= prevProgress && project.progress < stage.progress;

              return (
                <div
                  key={stage.key}
                  className="relative grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3.5 py-3"
                >
                  {idx < visibleStages.length - 1 && (
                    <span className="absolute bottom-[-12px] left-[10.5px] top-[34px] w-px bg-[var(--line)]" />
                  )}

                  {/* Dot / Checkmark */}
                  <span
                    className={`relative z-10 grid h-[22px] w-[22px] place-items-center rounded-full border transition-all duration-300 ${
                      isStageDone
                        ? "border-white bg-white text-zinc-950"
                        : isStageActive
                        ? "border-[#53FC18] bg-[var(--card)] shadow-[0_0_0_5px_rgba(83,252,24,0.16)]"
                        : "border-[var(--line)] bg-[var(--card)]"
                    }`}
                  >
                    {isStageDone && <Check className="h-3 w-3 stroke-[3]" />}
                    {isStageActive && (
                      <span className="h-2 w-2 animate-pulse rounded-full bg-[#53FC18]" />
                    )}
                  </span>

                  <span
                    className={`text-[14.5px] ${
                      isStageActive
                        ? "cm-shimmer-text font-medium"
                        : isStageDone
                        ? "text-white"
                        : "text-[var(--soft)]"
                    }`}
                  >
                    {stage.label}
                  </span>

                  <span className="text-xs tabular-nums text-[var(--soft)]">
                    {isStageDone ? "Done" : isStageActive ? `${project.progress}%` : ""}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 h-[3px] overflow-hidden rounded-full bg-[var(--line)]">
            <div
              className="h-full rounded-full bg-[#53FC18] transition-all duration-500"
              style={{ width: `${Math.max(8, project.progress)}%` }}
            />
          </div>

          <div className="mt-6 flex items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
            <span className="text-xs text-[var(--soft)]">
              Stuck or want to cancel? Stopping refunds unused credits.
            </span>
            <button
              type="button"
              disabled={stopping}
              onClick={handleStopProject}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
            >
              {stopping ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Square className="h-3 w-3 fill-current" />
              )}
              {stopping ? "Stopping…" : "Stop Processing"}
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      {/* ClipMint Results Header (.rhead) */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-6">
        <div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--soft)] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Create new video
          </Link>
          <h1 className="mt-2 font-display text-[clamp(30px,4vw,44px)] font-light tracking-[-0.04em] text-white">
            {isFailed ? "Processing failed" : "Your clips"}
          </h1>
          <p className="mt-1 text-sm text-[var(--soft)]">
            {project.title}
            {project.durationSeconds ? ` · ${fmtTs(project.durationSeconds * 1000)} source` : ""}
            {` · ${renderedClips.length} rendered`}
            {candidateClips.length > 0 ? ` · ${candidateClips.length} more moments found` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isDone && (
            <>
              <button
                type="button"
                disabled={discovering}
                onClick={handleDiscoverMoreClips}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#53FC18]/45 bg-[#53FC18]/12 px-4 text-[13.5px] font-semibold text-[#53FC18] transition hover:bg-[#53FC18]/20 disabled:opacity-50"
              >
                {discovering ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {discovering ? "Scanning…" : "Find More Clips"}
              </button>

              <button
                type="button"
                onClick={() => setShowCustomForm((v) => !v)}
                className="cm-pill h-10 px-4 text-[13.5px]"
              >
                <Scissors className="h-3.5 w-3.5 text-[#53FC18]" /> Custom Clip
              </button>
            </>
          )}

          <button
            type="button"
            onClick={fetchLatest}
            className="cm-pill h-10 px-4 text-[13.5px]"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as "score" | "time")}
            aria-label="Sort clips"
            className="h-10 rounded-full border border-[var(--line)] bg-[var(--card)] px-4 text-[13.5px] text-white outline-none focus:border-[#53FC18]"
          >
            <option value="score">Sort by score</option>
            <option value="time">Sort by timeline</option>
          </select>

          <DeleteProjectButton
            projectId={project.id}
            projectTitle={project.title}
            redirectToDashboard
          />
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#53FC18]/30 bg-[#53FC18]/10 px-4 py-2.5 text-xs text-zinc-100">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-zinc-400 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible Custom Clip Timestamp Builder */}
      {showCustomForm && isDone && (
        <form
          onSubmit={handleCreateCustomClip}
          className="rounded-2xl border border-[#53FC18]/35 bg-[var(--card)] p-5 space-y-3.5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-white">Cut Custom Clip From Any Timestamp</h2>
              <p className="text-xs text-[var(--soft)]">
                Enter mm:ss or seconds (max 3:00 per clip). Uses your project’s captions, memes, and campaign watermark.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="grid gap-1 text-xs text-zinc-300">
              Start (mm:ss)
              <input
                type="text"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                placeholder="12:30"
                className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 font-mono text-xs text-white outline-none focus:border-[#53FC18]"
              />
            </label>
            <label className="grid gap-1 text-xs text-zinc-300">
              End (mm:ss)
              <input
                type="text"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                placeholder="13:30"
                className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 font-mono text-xs text-white outline-none focus:border-[#53FC18]"
              />
            </label>
            <label className="grid gap-1 text-xs text-zinc-300 sm:col-span-2">
              Clip Title (optional)
              <input
                type="text"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="Leave blank to auto-title from transcript"
                className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-white outline-none focus:border-[#53FC18]"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creatingCustom}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#53FC18] px-4 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
            >
              {creatingCustom ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Scissors className="h-3.5 w-3.5" />
              )}
              {creatingCustom ? "Queueing…" : "Cut & Render Clip"}
            </button>
          </div>
        </form>
      )}

      {isFailed && (
        <div className="flex items-start gap-3 rounded-[16px] border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <div className="font-semibold">Pipeline stopped and reserved credits were refunded.</div>
            <div className="mt-1 text-xs text-rose-300/90">{project.errorMessage}</div>
          </div>
        </div>
      )}

      {/* Detected High-Catching Hype Peaks (click any spike to clip it!) */}
      {hypeEvents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--soft)]">
            <Flame className="h-3.5 w-3.5 text-[#53FC18]" /> Hype spikes (click to clip):
          </span>
          {hypeEvents.slice(0, 24).map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => openCustomAtSpike(ev.timestampMs)}
              title="Click to cut a custom clip around this hype peak"
              className={`rounded-full border px-2.5 py-0.5 tabular-nums transition hover:border-[#53FC18] hover:text-white ${
                ev.promotedToClip
                  ? "border-[#53FC18]/35 bg-[#53FC18]/10 text-[#53FC18]"
                  : "border-[var(--line)] bg-[var(--card)] text-[var(--soft)]"
              }`}
            >
              {fmtTs(ev.timestampMs)} · {Math.round(ev.audioHypeScore * 100)}%
            </button>
          ))}
        </div>
      )}

      {/* Section 1: Rendered / Rendering Clips */}
      {renderedClips.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
              Rendered Clips ({renderedClips.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {renderedClips.map((clip) => (
              <ClipStudioCard
                key={clip.id}
                clip={clip}
                availableMemes={availableMemes}
                onRefresh={fetchLatest}
              />
            ))}
          </div>
        </div>
      )}

      {/* Section 2: More Detected Moments Across the Entire Video */}
      {isDone && (
        <div className="space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--card)]/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold text-white">
                More Clips &amp; Moments Found ({candidateClips.length})
              </h2>
              <p className="text-xs text-[var(--soft)]">
                Browse other detected parts of the video by transcript &amp; score, then render only the ones you want.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {candidateClips.length > 0 && (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={candidateSearch}
                    onChange={(e) => setCandidateSearch(e.target.value)}
                    placeholder="Search transcript…"
                    className="h-9 w-48 rounded-lg border border-[var(--line)] bg-[var(--bg)] pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={discovering}
                onClick={handleDiscoverMoreClips}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#53FC18]/40 bg-[#53FC18]/10 px-3 text-xs font-semibold text-[#53FC18] hover:bg-[#53FC18]/20 disabled:opacity-50"
              >
                {discovering ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {candidateClips.length > 0 ? "Scan for Even More" : "Find More Moments"}
              </button>
            </div>
          </div>

          {filteredCandidates.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[var(--bg)]/60 p-6 text-center text-xs text-[var(--soft)]">
              {candidateClips.length === 0
                ? 'Click "Find More Moments" above to scan the rest of this video for additional clips, or use "Custom Clip" to cut any timestamp.'
                : "No moments matched your search filter."}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredCandidates.map((cand) => {
                const durSec = Math.max(1, Math.round((cand.endMs - cand.startMs) / 1000));
                const isQueueing = Boolean(renderingIds[cand.id]);
                const isDeleting = Boolean(deletingIds[cand.id]);
                return (
                  <div
                    key={cand.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.07] bg-[var(--bg)] p-4 transition hover:border-white/20"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.05] px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
                          <Clock className="h-3 w-3 text-[#53FC18]" />
                          {fmtTs(cand.startMs)} – {fmtTs(cand.endMs)} · {durSec}s
                        </span>
                        <span className="rounded-full border border-[#53FC18]/35 bg-[#53FC18]/10 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#53FC18]">
                          Score {cand.catchScore}
                        </span>
                      </div>

                      <div className="line-clamp-1 text-sm font-semibold text-white">
                        {cand.title}
                      </div>

                      {cand.transcriptPreview ? (
                        <p className="line-clamp-3 text-xs leading-relaxed text-zinc-400">
                          “{cand.transcriptPreview}”
                        </p>
                      ) : cand.hookSummary ? (
                        <p className="line-clamp-2 text-xs text-zinc-400">{cand.hookSummary}</p>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                      <button
                        type="button"
                        disabled={isQueueing}
                        onClick={() => handleRenderCandidate(cand.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#53FC18] px-3 text-xs font-bold text-zinc-950 transition hover:brightness-110 disabled:opacity-50"
                      >
                        {isQueueing ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current" />
                        )}
                        {isQueueing ? "Queueing…" : "Render Clip"}
                      </button>

                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/dashboard/studio/${cand.id}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 text-xs font-medium text-zinc-200 hover:border-white/25 hover:text-white"
                        >
                          <SlidersHorizontal className="h-3 w-3" /> Edit
                        </Link>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleDeleteCandidate(cand.id)}
                          aria-label="Remove moment"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-400 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-40"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
