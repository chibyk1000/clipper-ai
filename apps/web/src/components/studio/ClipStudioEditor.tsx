"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Download,
  RefreshCw,
  Loader2,
  Play,
  Pause,
  Plus,
  Trash2,
  Clock,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  CAPTION_PRESETS,
  type CaptionPresetId,
  type EditedWord,
  type LayoutMode,
  type MemeInsertMode,
} from "@clipper/shared";
import { FacecamBoxEditor, type NormalizedBox } from "./FacecamBoxEditor";

export interface StudioMemeInsert {
  id?: string;
  memeAssetId: string;
  memeTitle: string;
  triggerMs: number;
  durationMs: number;
  insertMode: MemeInsertMode;
  audioMixMode: "duck_original" | "mute_original" | "layer_sfx";
  aiRationale?: string | null;
}

export interface StudioMemeOption {
  id: string;
  title: string;
  category: string;
  insertMode: string;
  durationMs: number;
  videoUrl: string | null;
}

export interface StudioClipData {
  id: string;
  projectId: string;
  projectTitle: string;
  projectDurationMs: number;
  title: string;
  hookSummary: string | null;
  startMs: number;
  endMs: number;
  catchScore: number;
  layoutMode: LayoutMode;
  facecamBox: NormalizedBox | null;
  captionStyle: { presetId: string };
  editedWords: EditedWord[];
  videoUrl: string | null;
  thumbnailUrl: string | null;
  sourceFrameUrl: string;
  renderStatus: string;
  memeInserts: StudioMemeInsert[];
}

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, "0")}`;
}

export function ClipStudioEditor({
  initialClip,
  availableMemes,
}: {
  initialClip: StudioClipData;
  availableMemes: StudioMemeOption[];
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const tabsRef = useRef<HTMLDivElement | null>(null);

  const [clip, setClip] = useState<StudioClipData>(initialClip);
  const [title, setTitle] = useState(initialClip.title);
  const [startMs, setStartMs] = useState(initialClip.startMs);
  const [endMs, setEndMs] = useState(initialClip.endMs);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(initialClip.layoutMode);
  const [facecamBox, setFacecamBox] = useState<NormalizedBox>(
    initialClip.facecamBox ?? { x: 0.72, y: 0.04, w: 0.25, h: 0.30 }
  );
  const [captionPreset, setCaptionPreset] = useState<CaptionPresetId>(
    (initialClip.captionStyle?.presetId as CaptionPresetId) || "streamer_neon"
  );
  const [words, setWords] = useState<EditedWord[]>(initialClip.editedWords ?? []);
  const [inserts, setInserts] = useState<StudioMemeInsert[]>(initialClip.memeInserts ?? []);
  const [activeTab, setActiveTab] = useState<"captions" | "memes" | "frame" | "trim">("captions");
  const [tabUnderline, setTabUnderline] = useState({ left: 0, width: 0 });
  const [showLiveOverlay, setShowLiveOverlay] = useState(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [videoDurationMs, setVideoDurationMs] = useState(
    Math.max(1000, initialClip.endMs - initialClip.startMs)
  );
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [cacheBust, setCacheBust] = useState(() => Date.now());

  // Sliding underline under ClipMint editor tabs
  useEffect(() => {
    const container = tabsRef.current;
    if (!container) return;
    const btn = container.querySelector<HTMLElement>(`[data-tab="${activeTab}"]`);
    if (btn) {
      setTabUnderline({ left: btn.offsetLeft, width: btn.offsetWidth });
    }
  }, [activeTab]);

  // Keyboard shortcuts (Space = Play/Pause, J/L = ±2s)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key.toLowerCase() === "j") {
        seekToMs(Math.max(0, currentTimeMs - 2000));
      } else if (e.key.toLowerCase() === "l") {
        seekToMs(Math.min(videoDurationMs, currentTimeMs + 2000));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [currentTimeMs, videoDurationMs]);

  // Poll while FFmpeg worker is re-rendering
  useEffect(() => {
    if (clip.renderStatus !== "rendering") return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/clips/${clip.id}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data.clip && data.clip.renderStatus !== "rendering") {
        setClip((prev) => ({
          ...prev,
          renderStatus: data.clip.renderStatus,
          videoUrl: data.clip.videoUrl,
          thumbnailUrl: data.clip.thumbnailUrl,
        }));
        setCacheBust(Date.now());
        setToast(
          data.clip.renderStatus === "ready"
            ? "Re-render complete — playing updated MP4."
            : "Re-render failed. Check worker logs."
        );
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [clip.id, clip.renderStatus]);

  const shiftedWords = useMemo(() => {
    const cutaways = inserts
      .filter((m) => m.insertMode === "cutaway_full")
      .sort((a, b) => a.triggerMs - b.triggerMs);
    if (cutaways.length === 0) return words;
    return words.map((w) => {
      let offset = 0;
      for (const cut of cutaways) {
        if (w.startMs >= cut.triggerMs) offset += cut.durationMs;
      }
      return { ...w, startMs: w.startMs + offset, endMs: w.endMs + offset };
    });
  }, [words, inserts]);

  const activePresetCfg = CAPTION_PRESETS[captionPreset];
  const activeCaptionChunk = useMemo(() => {
    if (!showLiveOverlay || shiftedWords.length === 0) return null;
    const chunkSize = activePresetCfg.wordsPerChunk;
    for (let i = 0; i < shiftedWords.length; i += chunkSize) {
      const chunk = shiftedWords.slice(i, i + chunkSize);
      const chunkStart = chunk[0].startMs;
      const chunkEnd = chunk[chunk.length - 1].endMs + 160;
      if (currentTimeMs >= chunkStart && currentTimeMs <= chunkEnd) {
        let activeIdx = 0;
        chunk.forEach((w, idx) => {
          if (currentTimeMs >= w.startMs) activeIdx = idx;
        });
        return { chunk, activeIdx };
      }
    }
    return null;
  }, [shiftedWords, currentTimeMs, activePresetCfg.wordsPerChunk, showLiveOverlay]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) v.play();
    else v.pause();
  }

  function seekToMs(ms: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, ms / 1000);
    setCurrentTimeMs(ms);
  }

  function addMemeAtPlayhead() {
    const first = availableMemes[0];
    if (!first) return;
    const trigger = Math.max(
      1500,
      Math.min(Math.max(2000, endMs - startMs - 1500), Math.round(currentTimeMs || 3500))
    );
    setInserts((prev) =>
      [
        ...prev,
        {
          memeAssetId: first.id,
          memeTitle: first.title,
          triggerMs: trigger,
          durationMs: first.durationMs,
          insertMode: (first.insertMode as MemeInsertMode) || "cutaway_full",
          audioMixMode: (first.insertMode === "cutaway_full" ? "mute_original" : "duck_original") as
            | "mute_original"
            | "duck_original",
          aiRationale: "Placed manually in Studio",
        },
      ].sort((a, b) => a.triggerMs - b.triggerMs)
    );
  }

  async function handleSaveAndRerender() {
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch(`/api/clips/${clip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || clip.title,
          startMs,
          endMs: Math.max(startMs + 2000, endMs),
          layoutMode,
          captionPreset,
          facecamBox: layoutMode === "facecam_gameplay" ? facecamBox : null,
          editedWords: words,
          memeInserts: inserts.map((ins) => ({
            memeAssetId: ins.memeAssetId,
            triggerMs: ins.triggerMs,
            durationMs: ins.durationMs,
            insertMode: ins.insertMode,
            audioMixMode: ins.audioMixMode,
            aiRationale: ins.aiRationale ?? undefined,
          })),
          triggerRerender: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setToast(data.error ?? "Failed to queue re-render.");
        return;
      }
      setClip((prev) => ({ ...prev, renderStatus: "rendering" }));
      setToast("Saved — compositing updated MP4 with FFmpeg…");
    } finally {
      setSaving(false);
    }
  }

  const clipSpanMs = Math.max(1000, endMs - startMs);
  const playheadPct = Math.min(100, (currentTimeMs / Math.max(1, videoDurationMs)) * 100);
  const rulerTicks = useMemo(() => {
    const totalSec = Math.max(4, Math.ceil(videoDurationMs / 1000));
    const step = totalSec > 40 ? 10 : totalSec > 18 ? 5 : 2;
    const ticks: number[] = [];
    for (let s = 0; s <= totalSec; s += step) ticks.push(s);
    return ticks;
  }, [videoDurationMs]);

  return (
    /* Full-viewport ClipMint Split Editor breaking out of main container cleanly */
    <section
      aria-label="Clip editor"
      className="fixed inset-x-0 bottom-0 top-[61px] z-30 grid grid-rows-[auto_minmax(0,1fr)] bg-[var(--bg)]"
    >
      {/* Top Editor Action Bar (.ebar) */}
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[var(--line)] bg-[var(--bg)] px-4 py-2.5">
        <Link
          href={`/dashboard/projects/${clip.projectId}`}
          className="cm-pill h-9 px-3.5 text-[13px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Clips
        </Link>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="min-w-[160px] flex-1 truncate rounded-lg border border-transparent bg-transparent px-2 py-1 font-display text-[16px] font-medium text-white outline-none focus:border-[var(--line)] focus:bg-[var(--card)]"
        />

        {toast && (
          <span className="hidden rounded-full border border-[#53FC18]/30 bg-[#53FC18]/10 px-3 py-1 text-xs font-medium text-[#53FC18] xl:inline-block">
            {toast}
          </span>
        )}

        <button
          type="button"
          onClick={handleSaveAndRerender}
          disabled={saving || clip.renderStatus === "rendering"}
          className="cm-pill h-9 px-4 text-[13px]"
        >
          {saving || clip.renderStatus === "rendering" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#53FC18]" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {clip.renderStatus === "rendering" ? "Rendering…" : "Re-render"}
        </button>

        {clip.videoUrl && (
          <a
            href={`${clip.videoUrl}?v=${cacheBust}`}
            download={`${title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.mp4`}
            className="cm-go h-9 px-4 text-[13px]"
          >
            <span>Export</span>
            <Download className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {/* Main Split Body (.ebody: Left dot-grid stage + Right 430px inspector) */}
      <div className="grid min-h-0 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_430px] lg:overflow-hidden">
        {/* LEFT: Dot-Grid Preview Stage + Multi-Track Timeline (.stage2) */}
        <div className="cm-stage-dots grid min-h-[540px] grid-rows-[minmax(0,1fr)_auto_auto] gap-3.5 p-5 lg:min-h-0">
          {/* Centered Vertical Preview Canvas */}
          <div className="relative flex min-h-0 items-center justify-center">
            <div className="relative aspect-[9/16] h-full max-h-full overflow-hidden rounded-[16px] bg-black shadow-[0_0_0_1px_rgba(255,255,255,0.09),0_30px_80px_-20px_rgba(0,0,0,0.9)]">
              {clip.videoUrl ? (
                <video
                  ref={videoRef}
                  key={`${clip.videoUrl}-${cacheBust}`}
                  src={`${clip.videoUrl}?v=${cacheBust}`}
                  poster={clip.thumbnailUrl ?? undefined}
                  playsInline
                  onClick={togglePlay}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) setVideoDurationMs(Math.round(dur * 1000));
                  }}
                  onTimeUpdate={(e) =>
                    setCurrentTimeMs(Math.round(e.currentTarget.currentTime * 1000))
                  }
                  className="h-full w-full cursor-pointer object-contain"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                  No preview available
                </div>
              )}

              {/* Live Browser Caption Preview Overlay */}
              {activeCaptionChunk && (
                <div
                  style={{ top: `${activePresetCfg.positionY}%` }}
                  className="pointer-events-none absolute inset-x-3 -translate-y-1/2 text-center"
                >
                  <div
                    className="inline-flex flex-wrap justify-center gap-1 rounded-lg px-2 py-0.5"
                    style={{
                      backgroundColor: activePresetCfg.backgroundColor
                        ? `${activePresetCfg.backgroundColor}cc`
                        : "transparent",
                    }}
                  >
                    {activeCaptionChunk.chunk.map((w, idx) => {
                      const isActive = idx === activeCaptionChunk.activeIdx;
                      const display = activePresetCfg.uppercase ? w.text.toUpperCase() : w.text;
                      return (
                        <span
                          key={`${w.startMs}-${idx}`}
                          style={{
                            color: isActive
                              ? activePresetCfg.highlightColor
                              : activePresetCfg.primaryColor,
                            textShadow: `0 2px 6px ${activePresetCfg.outlineColor}`,
                            transform: isActive ? "scale(1.08)" : "scale(1)",
                          }}
                          className="inline-block text-lg font-black tracking-tight transition-transform duration-75"
                        >
                          {display}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {clip.renderStatus === "rendering" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-zinc-950/80 text-xs font-semibold text-white">
                  <Loader2 className="mb-2 h-7 w-7 animate-spin text-[#53FC18]" />
                  Compositing updated MP4…
                </div>
              )}
            </div>
          </div>

          {/* Transport Bar (.ctrl) */}
          <div className="mx-auto flex w-full max-w-[740px] items-center gap-3 text-zinc-300">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause" : "Play"}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
            </button>

            <input
              type="range"
              min={0}
              max={videoDurationMs}
              step={50}
              value={Math.min(videoDurationMs, currentTimeMs)}
              onChange={(e) => seekToMs(Number(e.target.value))}
              className="flex-1 accent-[#53FC18]"
            />

            <span className="min-w-[82px] text-right font-mono text-xs tabular-nums text-[var(--soft)]">
              {fmtClock(currentTimeMs)} / {fmtClock(videoDurationMs)}
            </span>

            <button
              type="button"
              onClick={() => setShowLiveOverlay((v) => !v)}
              className={`inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[11.5px] font-medium transition ${
                showLiveOverlay
                  ? "border-[#53FC18]/40 bg-[#53FC18]/15 text-[#53FC18]"
                  : "border-white/15 bg-white/5 text-zinc-400"
              }`}
            >
              {showLiveOverlay ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
              Live captions
            </button>
          </div>

          {/* ClipMint-Style Multi-Track Dark Timeline (.tlwrap) */}
          <div className="mx-auto w-full max-w-[860px] overflow-hidden rounded-[14px] border border-white/[0.09] bg-[#111115]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-3 py-1.5 text-[11.5px] text-[var(--soft)]">
              <div className="flex items-center gap-2">
                <span className="font-medium text-zinc-300">Timeline</span>
                <span>·</span>
                <span className="tabular-nums">
                  {(startMs / 1000).toFixed(1)}s – {(endMs / 1000).toFixed(1)}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("memes");
                  addMemeAtPlayhead();
                }}
                disabled={availableMemes.length === 0}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2.5 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/25 disabled:opacity-40"
              >
                <Plus className="h-3 w-3" /> Drop meme @ {fmtClock(currentTimeMs)}
              </button>
            </div>

            <div className="relative px-3 pb-3 pt-1">
              {/* Ruler Ticks */}
              <div
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
                  seekToMs(Math.round(pct * videoDurationMs));
                }}
                className="relative h-5 cursor-col-resize border-b border-white/[0.07]"
              >
                {rulerTicks.map((sec) => {
                  const pct = Math.min(98, (sec / Math.max(1, videoDurationMs / 1000)) * 100);
                  return (
                    <span
                      key={sec}
                      style={{ left: `${pct}%` }}
                      className="pointer-events-none absolute top-0.5 -translate-x-1/2 font-mono text-[10px] text-zinc-500"
                    >
                      {sec}s
                    </span>
                  );
                })}
              </div>

              {/* Track 1: Video Strip */}
              <div className="relative mt-2 h-9 overflow-hidden rounded-lg border border-[#53FC18]/30 bg-zinc-900/90 px-2.5 flex items-center justify-between text-[11px] text-zinc-300">
                <span className="truncate font-medium">
                  Main Video ({layoutMode.replace("_", " + ")})
                </span>
                <span className="font-mono text-[10px] text-[#53FC18]">
                  Score {clip.catchScore}
                </span>
              </div>

              {/* Track 2: Caption Blocks (ClipMint yellow strip) */}
              <div className="relative mt-1.5 h-5 overflow-hidden rounded bg-zinc-950/80">
                {shiftedWords.slice(0, 40).map((w, i) => {
                  const left = Math.min(96, (w.startMs / Math.max(1, videoDurationMs)) * 100);
                  const width = Math.max(
                    1.5,
                    ((w.endMs - w.startMs) / Math.max(1, videoDurationMs)) * 100
                  );
                  return (
                    <button
                      key={`${w.startMs}-${i}`}
                      type="button"
                      onClick={() => seekToMs(w.startMs)}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      className="absolute inset-y-0 truncate rounded-[3px] bg-amber-400/25 px-1 text-left text-[9.5px] leading-5 text-amber-200 hover:bg-amber-400/40"
                    >
                      {w.text}
                    </button>
                  );
                })}
              </div>

              {/* Track 3: AI Meme Inserts Track (Electric Violet) */}
              <div className="relative mt-1.5 h-6 overflow-hidden rounded bg-zinc-950/80">
                {inserts.length === 0 ? (
                  <span className="px-2 text-[10px] leading-6 text-zinc-600">
                    AI Meme track (empty)
                  </span>
                ) : (
                  inserts.map((ins, i) => {
                    const left = Math.min(90, Math.max(0, (ins.triggerMs / clipSpanMs) * 100));
                    const width = Math.max(8, Math.min(28, (ins.durationMs / clipSpanMs) * 100));
                    return (
                      <button
                        key={`${ins.memeAssetId}-${i}`}
                        type="button"
                        onClick={() => {
                          setActiveTab("memes");
                          seekToMs(ins.triggerMs);
                        }}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        className="absolute inset-y-0.5 truncate rounded border border-violet-400/60 bg-violet-500/40 px-1.5 text-[10px] font-semibold text-violet-100 hover:bg-violet-500/60"
                      >
                        {ins.memeTitle}
                      </button>
                    );
                  })
                )}
              </div>

              {/* White Vertical Playhead Needle */}
              <div
                style={{ left: `calc(12px + (100% - 24px) * ${playheadPct / 100})` }}
                className="pointer-events-none absolute bottom-2 top-1 z-20 w-[2px] bg-white shadow-[0_0_8px_rgba(255,255,255,0.65)]"
              />
            </div>
          </div>
        </div>

        {/* RIGHT: ClipMint 430px Tabbed Inspector (.side) */}
        <aside className="flex flex-col border-t border-[var(--line)] bg-[var(--card)] lg:overflow-y-auto lg:border-l lg:border-t-0">
          {/* Sliding Underline Tabs (.tabs) */}
          <div
            ref={tabsRef}
            role="tablist"
            className="no-scrollbar relative flex shrink-0 border-b border-[var(--line)] px-4"
          >
            {[
              { id: "captions", label: `Captions (${words.length})` },
              { id: "memes", label: `AI Memes (${inserts.length})` },
              { id: "frame", label: "Frame" },
              { id: "trim", label: "Trim" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                data-tab={t.id}
                onClick={() => setActiveTab(t.id as "captions" | "memes" | "frame" | "trim")}
                className={`h-[44px] flex-1 whitespace-nowrap text-[13px] font-medium transition-colors ${
                  activeTab === t.id ? "text-white" : "text-[var(--soft)] hover:text-zinc-200"
                }`}
              >
                {t.label}
              </button>
            ))}
            <span
              style={{ left: tabUnderline.left, width: tabUnderline.width }}
              className="pointer-events-none absolute bottom-0 h-[2px] bg-[#53FC18] transition-all duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
            />
          </div>

          {/* Tab Panes */}
          <div className="flex-1 space-y-5 p-5">
            {activeTab === "captions" && (
              <div className="space-y-5">
                <div>
                  <p className="text-[12px] font-medium text-[var(--soft)]">Caption style</p>
                  <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                    {Object.values(CAPTION_PRESETS).map((preset) => {
                      const on = captionPreset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setCaptionPreset(preset.id)}
                          className={`rounded-[12px] border p-3 text-left transition ${
                            on
                              ? "border-[#53FC18] bg-[#53FC18]/10 shadow-[0_0_0_2px_rgba(83,252,24,0.18)]"
                              : "border-[var(--line)] bg-[var(--bg)] hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-semibold text-white">{preset.name}</span>
                            <span
                              className="h-3 w-3 rounded-full"
                              style={{ backgroundColor: preset.highlightColor }}
                            />
                          </div>
                          <p className="mt-1 line-clamp-2 text-[11px] text-[var(--soft)]">
                            {preset.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] font-medium text-[var(--soft)]">Fix caption words</p>
                    <span className="text-[11px] text-zinc-500">Click to seek · × delete</span>
                  </div>
                  <div className="mt-2.5 max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
                    {words.length === 0 ? (
                      <p className="text-xs text-zinc-500">No transcript words available.</p>
                    ) : (
                      words.map((w, idx) => {
                        const active =
                          currentTimeMs >= w.startMs && currentTimeMs <= w.endMs + 160;
                        return (
                          <div
                            key={`${w.startMs}-${idx}`}
                            className="grid grid-cols-[48px_minmax(0,1fr)_28px] items-center gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => seekToMs(w.startMs)}
                              className={`text-left font-mono text-[11.5px] tabular-nums ${
                                active ? "text-[#53FC18]" : "text-[var(--soft)] hover:text-white"
                              }`}
                            >
                              {(w.startMs / 1000).toFixed(1)}s
                            </button>
                            <input
                              type="text"
                              value={w.text}
                              onFocus={() => seekToMs(w.startMs)}
                              onChange={(e) => {
                                const val = e.target.value;
                                setWords((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, text: val } : item))
                                );
                              }}
                              className={`h-9 rounded-[9px] border px-2.5 text-[13.5px] text-white outline-none ${
                                active
                                  ? "border-[#53FC18]/60 bg-[#53FC18]/10"
                                  : "border-[var(--line)] bg-[var(--bg)] focus:border-[#53FC18]"
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() => setWords((prev) => prev.filter((_, i) => i !== idx))}
                              className="grid h-7 w-7 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                              title="Remove word"
                            >
                              ×
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === "memes" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-[var(--soft)]">
                    Cutaways auto-shift captions so lip-sync stays exact.
                  </p>
                  <button
                    type="button"
                    onClick={addMemeAtPlayhead}
                    disabled={availableMemes.length === 0}
                    className="cm-pill h-8 px-3 text-xs text-violet-200"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>

                {inserts.length === 0 ? (
                  <div className="rounded-[14px] border border-dashed border-[var(--line)] p-8 text-center text-xs text-[var(--soft)]">
                    No memes on this clip yet. Scrub to a punchline and click Add.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {inserts.map((ins, idx) => (
                      <div
                        key={idx}
                        className="space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg)] p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-white">
                            {ins.memeTitle}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setInserts((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, triggerMs: Math.round(currentTimeMs) } : item
                                  )
                                )
                              }
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] px-2 text-[11px] text-zinc-300 hover:text-white"
                            >
                              <Clock className="h-3 w-3" /> Snap
                            </button>
                            <button
                              type="button"
                              onClick={() => setInserts((prev) => prev.filter((_, i) => i !== idx))}
                              className="rounded-lg p-1 text-zinc-500 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <select
                          value={ins.memeAssetId}
                          onChange={(e) => {
                            const picked = availableMemes.find((m) => m.id === e.target.value);
                            if (!picked) return;
                            setInserts((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      memeAssetId: picked.id,
                                      memeTitle: picked.title,
                                      durationMs: picked.durationMs,
                                    }
                                  : item
                              )
                            );
                          }}
                          className="h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--card)] px-2.5 text-xs text-white"
                        >
                          {availableMemes.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.title} ({m.category})
                            </option>
                          ))}
                        </select>

                        <select
                          value={ins.insertMode}
                          onChange={(e) =>
                            setInserts((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? {
                                      ...item,
                                      insertMode: e.target.value as MemeInsertMode,
                                      audioMixMode:
                                        e.target.value === "cutaway_full"
                                          ? "mute_original"
                                          : "duck_original",
                                    }
                                  : item
                              )
                            )
                          }
                          className="h-9 w-full rounded-[9px] border border-[var(--line)] bg-[var(--card)] px-2.5 text-xs text-white"
                        >
                          <option value="cutaway_full">Full-screen cutaway</option>
                          <option value="greenscreen_chroma">Green-screen overlay</option>
                          <option value="pip_overlay">Picture-in-Picture box</option>
                        </select>

                        <div>
                          <div className="mb-1 flex justify-between text-[11px] text-[var(--soft)]">
                            <span>Trigger beat</span>
                            <span className="font-mono text-white">
                              {(ins.triggerMs / 1000).toFixed(1)}s
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1000}
                            max={Math.max(2000, clipSpanMs - 1000)}
                            step={100}
                            value={ins.triggerMs}
                            onChange={(e) =>
                              setInserts((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, triggerMs: Number(e.target.value) } : item
                                )
                              )
                            }
                            className="w-full accent-violet-400"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === "frame" && (
              <div className="space-y-4">
                <label className="grid gap-1.5 text-xs font-medium text-[var(--soft)]">
                  Layout mode
                  <select
                    value={layoutMode}
                    onChange={(e) => setLayoutMode(e.target.value as LayoutMode)}
                    className="h-10 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-white"
                  >
                    <option value="facecam_gameplay">Streamer Facecam + Gameplay Split</option>
                    <option value="single_track">Single Speaker Active Track</option>
                    <option value="split_duo">2-Speaker Podcast Split</option>
                    <option value="fill_blur">Full Screen over Blur</option>
                  </select>
                </label>

                {layoutMode === "facecam_gameplay" && (
                  <FacecamBoxEditor
                    frameUrl={clip.sourceFrameUrl}
                    box={facecamBox}
                    onChange={setFacecamBox}
                  />
                )}
              </div>
            )}

            {activeTab === "trim" && (
              <div className="space-y-4">
                <p className="text-xs text-[var(--soft)]">
                  Start right on the hook — the first two seconds decide retention.
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5 text-xs text-[var(--soft)]">
                    Start (sec)
                    <input
                      type="number"
                      step={0.2}
                      min={0}
                      max={Math.max(0, (endMs - 3000) / 1000)}
                      value={(startMs / 1000).toFixed(1)}
                      onChange={(e) => setStartMs(Math.max(0, Math.round(Number(e.target.value) * 1000)))}
                      className="h-10 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-white"
                    />
                  </label>
                  <label className="grid gap-1.5 text-xs text-[var(--soft)]">
                    End (sec)
                    <input
                      type="number"
                      step={0.2}
                      min={(startMs + 3000) / 1000}
                      max={Math.max(endMs, clip.projectDurationMs) / 1000}
                      value={(endMs / 1000).toFixed(1)}
                      onChange={(e) =>
                        setEndMs(Math.max(startMs + 3000, Math.round(Number(e.target.value) * 1000)))
                      }
                      className="h-10 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-sm text-white"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setStartMs((s) => Math.max(0, s - 1000))}
                    className="cm-pill h-9 text-xs"
                  >
                    Start −1s
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartMs((s) => Math.min(endMs - 3000, s + 1000))}
                    className="cm-pill h-9 text-xs"
                  >
                    Start +1s
                  </button>
                  <button
                    type="button"
                    onClick={() => setEndMs((e) => Math.max(startMs + 3000, e - 1000))}
                    className="cm-pill h-9 text-xs"
                  >
                    End −1s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEndMs((e) => Math.min(Math.max(e, clip.projectDurationMs), e + 1000))
                    }
                    className="cm-pill h-9 text-xs"
                  >
                    End +1s
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
