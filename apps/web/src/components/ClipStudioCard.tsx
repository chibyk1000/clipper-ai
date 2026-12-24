"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  Download,
  Share2,
  Check,
  Play,
  Loader2,
  SmilePlus,
  Trash2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import type { LayoutMode, MemeInsertMode } from "@clipper/shared";

export interface MemeAssetOption {
  id: string;
  title: string;
  category: string;
  insertMode: string;
  durationMs: number;
}

export interface ClipMemeInsertItem {
  id?: string;
  memeAssetId: string;
  memeTitle: string;
  memeCategory?: string;
  triggerMs: number;
  durationMs: number;
  insertMode: MemeInsertMode;
  audioMixMode: "duck_original" | "mute_original" | "layer_sfx";
  aiRationale?: string | null;
}

export interface ClipItem {
  id: string;
  title: string;
  hookSummary: string | null;
  startMs: number;
  endMs: number;
  catchScore: number;
  scoreBreakdown: {
    hookNarrative: number;
    audioHype: number;
    visualAction: number;
    chatVelocity: number;
    rationale: string;
  };
  layoutMode: LayoutMode;
  captionStyle: { presetId: string };
  memeIntensity: string;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  renderStatus: string;
  transcriptPreview?: string;
  memeInserts: ClipMemeInsertItem[];
}

interface Props {
  clip: ClipItem;
  availableMemes: MemeAssetOption[];
  onRefresh: () => void;
}

function formatDur(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export function ClipStudioCard({ clip, onRefresh }: Props) {
  const thumbRef = useRef<HTMLDivElement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [retrying, setRetrying] = useState(false);

  async function handleRetryRender() {
    setRetrying(true);
    try {
      const res = await fetch(`/api/clips/${clip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ triggerRerender: true }),
      });
      if (res.ok) {
        onRefresh();
      }
    } finally {
      setRetrying(false);
    }
  }

  async function handleDeleteClip() {
    if (!confirm(`Delete clip "${clip.title}"? This removes it from storage permanently.`)) {
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/clips/${clip.id}`, { method: "DELETE" });
      if (res.ok) {
        onRefresh();
      }
    } finally {
      setDeleting(false);
    }
  }
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const clipDurationMs = Math.max(1000, clip.endMs - clip.startMs);
  const ringRadius = 20;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - Math.min(100, Math.max(0, clip.catchScore)) / 100);

  function handleThumbMove(e: React.PointerEvent<HTMLDivElement>) {
    const el = thumbRef.current;
    if (!el || playing) return;
    const r = el.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    el.style.transform = `perspective(700px) rotateX(${(0.5 - py) * 6}deg) rotateY(${(px - 0.5) * 8}deg)`;
  }

  function handleThumbLeave() {
    if (thumbRef.current) thumbRef.current.style.transform = "";
  }

  function toggleInlinePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }

  async function handleCopyShareLink() {
    const res = await fetch(`/api/clips/${clip.id}/share`, { method: "POST" });
    if (!res.ok) return;
    const data = await res.json();
    if (data.shareUrl) {
      await navigator.clipboard.writeText(data.shareUrl).catch(() => {});
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2200);
    }
  }

  function trackExportFeedback() {
    fetch(`/api/clips/${clip.id}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signal: "export" }),
    }).catch(() => {});
  }

  const subs = [
    { label: "Hook", value: clip.scoreBreakdown?.hookNarrative ?? 82 },
    { label: "Audio", value: clip.scoreBreakdown?.audioHype ?? 80 },
    { label: "Visual", value: clip.scoreBreakdown?.visualAction ?? 76 },
    { label: "Chat", value: clip.scoreBreakdown?.chatVelocity ?? 78 },
  ];

  return (
    <article className="cm-spot cm-rise group flex flex-col overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--card)] transition-all duration-500 hover:-translate-y-1 hover:shadow-[0_24px_50px_-28px_rgba(0,0,0,0.8)]">
      {/* 3D Tilt Vertical Thumbnail / Inline Player */}
      <div
        ref={thumbRef}
        onPointerMove={handleThumbMove}
        onPointerLeave={handleThumbLeave}
        className="relative aspect-[9/16] w-full overflow-hidden bg-black transition-transform duration-300 ease-out"
      >
        {clip.videoUrl ? (
          <video
            ref={videoRef}
            key={`${clip.videoUrl}-${clip.renderStatus}`}
            src={`${clip.videoUrl}?t=${encodeURIComponent(clip.renderStatus)}`}
            poster={clip.thumbnailUrl ?? undefined}
            controls={playing}
            playsInline
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.03]"
          />
        ) : clip.renderStatus === "failed" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2.5 px-4 text-center">
            <AlertCircle className="h-6 w-6 text-rose-400" />
            <div className="text-xs font-semibold text-rose-200">Render failed</div>
            <p className="text-[11px] leading-snug text-zinc-400">
              Source video could not be fetched (e.g. expired YouTube cookies).
            </p>
            <button
              type="button"
              disabled={retrying}
              onClick={handleRetryRender}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#53FC18] px-3 py-1.5 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
            >
              {retrying ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Retry Render
            </button>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-500">
            Rendering…
          </div>
        )}

        {/* Centered floating play pill (ClipMint .thumb .play) */}
        {!playing && clip.videoUrl && clip.renderStatus !== "rendering" && (
          <button
            type="button"
            onClick={toggleInlinePlay}
            aria-label="Play clip preview"
            className="absolute inset-0 z-10 grid place-items-center bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          >
            <span className="grid h-[54px] w-[54px] scale-90 place-items-center rounded-full bg-white/95 text-zinc-950 shadow-xl transition-transform duration-300 group-hover:scale-100">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </button>
        )}

        {clip.renderStatus === "rendering" && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-zinc-950/80 text-xs font-semibold text-white">
            <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#53FC18]" />
            Re-rendering…
          </div>
        )}

        {/* Circular SVG Virality Score Ring (ClipMint .score) */}
        <div
          title="High-Catching Virality Score"
          className="pointer-events-none absolute bottom-3 left-3 z-20 grid h-[50px] w-[50px] place-items-center rounded-full bg-zinc-950/75 backdrop-blur-md"
        >
          <svg width="50" height="50" className="absolute inset-0 -rotate-90">
            <circle
              cx="25"
              cy="25"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="3"
            />
            <circle
              cx="25"
              cy="25"
              r={ringRadius}
              fill="none"
              stroke="#53FC18"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
            />
          </svg>
          <b className="font-display text-[15px] font-semibold tabular-nums text-white">
            {clip.catchScore}
          </b>
        </div>

        {/* Duration Pill (ClipMint .dur) */}
        <span className="pointer-events-none absolute bottom-3 right-3 z-20 rounded-full bg-zinc-950/80 px-2.5 py-1 text-[12px] font-medium tabular-nums text-white backdrop-blur-md">
          {formatDur(clipDurationMs)}
        </span>
      </div>

      {/* Card Meta Body (ClipMint .meta + .subs) */}
      <div className="relative z-10 flex flex-1 flex-col gap-3 p-4">
        <div>
          <h3 className="line-clamp-2 font-display text-[17px] font-medium leading-snug tracking-tight text-white">
            {clip.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--soft)]">
            <span>{clip.layoutMode.replace("_", " + ")}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 text-violet-300">
              <SmilePlus className="h-3 w-3" />
              {clip.memeInserts.length} meme{clip.memeInserts.length === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        {/* 4-Column Sub-Score Bars (ClipMint .subs) */}
        <div className="grid grid-cols-4 gap-2">
          {subs.map((s) => (
            <div key={s.label} className="text-[11px] text-[var(--soft)]">
              <b className="block font-display text-[15px] font-medium tabular-nums text-white">
                {s.value}
              </b>
              <span>{s.label}</span>
              <i className="mt-1.5 block h-[2px] overflow-hidden rounded-full bg-[var(--line)]">
                <u
                  className="cm-bar-grow block h-full bg-[#53FC18]"
                  style={{ width: `${Math.min(100, s.value)}%` }}
                />
              </i>
            </div>
          ))}
        </div>

        {clip.hookSummary && (
          <p className="line-clamp-2 text-[13px] leading-relaxed text-[var(--soft)]">
            {clip.hookSummary}
          </p>
        )}

        {/* Meme Badges preview */}
        {clip.memeInserts.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {clip.memeInserts.slice(0, 2).map((ins, i) => (
              <span
                key={`${ins.memeAssetId}-${i}`}
                className="truncate rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-200"
              >
                {ins.memeTitle} @ {(ins.triggerMs / 1000).toFixed(1)}s
              </span>
            ))}
          </div>
        )}

        {/* Clean ClipMint Pill Actions */}
        <div className="mt-auto flex items-center gap-2 pt-2">
          <Link
            href={`/dashboard/studio/${clip.id}`}
            className="cm-go h-10 flex-1 text-[13.5px]"
          >
            Edit
          </Link>
          {clip.videoUrl && (
            <a
              href={clip.videoUrl}
              onClick={trackExportFeedback}
              download={`${clip.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.mp4`}
              title="Download MP4"
              className="cm-pill h-10 px-3.5 text-[13px]"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={handleCopyShareLink}
            title="Copy public review link"
            className="cm-pill h-10 px-3.5 text-[13px]"
          >
            {copiedShare ? (
              <Check className="h-3.5 w-3.5 text-[#53FC18]" />
            ) : (
              <Share2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleDeleteClip}
            title="Delete clip"
            className="inline-flex h-10 items-center justify-center rounded-full border border-rose-500/35 bg-rose-500/10 px-3 text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
          >
            {deleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </article>
  );
}
