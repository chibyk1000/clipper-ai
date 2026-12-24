"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, Check, Flame, AlertCircle, Square, Loader2 } from "lucide-react";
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

  const sortedClips = useMemo(() => {
    const copy = [...clips];
    if (sortBy === "time") {
      copy.sort((a, b) => a.startMs - b.startMs);
    } else {
      copy.sort((a, b) => b.catchScore - a.catchScore);
    }
    return copy;
  }, [clips, sortBy]);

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
            {project.durationSeconds ? ` · ${project.durationSeconds}s source` : ""}
            {` · ${clips.length} high-catching clip${clips.length === 1 ? "" : "s"}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

      {isFailed && (
        <div className="flex items-start gap-3 rounded-[16px] border border-rose-500/40 bg-rose-500/10 p-5 text-sm text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <div className="font-semibold">Pipeline stopped and reserved credits were refunded.</div>
            <div className="mt-1 text-xs text-rose-300/90">{project.errorMessage}</div>
          </div>
        </div>
      )}

      {/* Detected High-Catching Hype Peaks */}
      {hypeEvents.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-[var(--soft)]">
            <Flame className="h-3.5 w-3.5 text-[#53FC18]" /> Hype spikes:
          </span>
          {hypeEvents.map((ev) => (
            <span
              key={ev.id}
              className={`rounded-full border px-2.5 py-0.5 tabular-nums ${
                ev.promotedToClip
                  ? "border-[#53FC18]/35 bg-[#53FC18]/10 text-[#53FC18]"
                  : "border-[var(--line)] bg-[var(--card)] text-[var(--soft)]"
              }`}
            >
              {(ev.timestampMs / 1000).toFixed(1)}s · {Math.round(ev.audioHypeScore * 100)}%
            </span>
          ))}
        </div>
      )}

      {/* Responsive ClipMint Card Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {sortedClips.map((clip) => (
          <ClipStudioCard
            key={clip.id}
            clip={clip}
            availableMemes={availableMemes}
            onRefresh={fetchLatest}
          />
        ))}
      </div>
    </div>
  );
}
