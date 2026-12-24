"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Radio, Upload, Scissors } from "lucide-react";
import {
  CAPTION_PRESETS,
  parseStreamOrVideoUrl,
  type CaptionPresetId,
  type LayoutMode,
  type MemeIntensity,
} from "@clipper/shared";

export function CreateProjectForm() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [dragOver, setDragOver] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>("auto");
  const [memeIntensity, setMemeIntensity] = useState<MemeIntensity>("viral");
  const [captionPreset, setCaptionPreset] = useState<CaptionPresetId>("streamer_neon");
  const [targetClipCount, setTargetClipCount] = useState(3);
  const [topicPrompt, setTopicPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detectedPlatform = useMemo(
    () => (sourceUrl.trim() ? parseStreamOrVideoUrl(sourceUrl) : null),
    [sourceUrl]
  );

  const canSubmit = Boolean(file || sourceUrl.trim());

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setSubmitting(true);
    try {
      let uploadedR2Key: string | undefined;

      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("kind", "source");
        const upRes = await fetch("/api/uploads", { method: "POST", body: fd });
        const upData = await upRes.json();
        if (!upRes.ok) {
          setError(upData.error ?? "Upload failed.");
          setSubmitting(false);
          return;
        }
        uploadedR2Key = upData.key;
      }

      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceUrl: sourceUrl.trim() || undefined,
          sourceR2Key: uploadedR2Key,
          title: file ? file.name.replace(/\.[^.]+$/, "") : undefined,
          settings: {
            targetClipCount,
            minClipSeconds: 12,
            maxClipSeconds: 60,
            layoutMode,
            memeIntensity,
            captionPreset,
            topicPrompt: topicPrompt.trim() || undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to start clipping project.");
        setSubmitting(false);
        return;
      }
      router.push(`/dashboard/projects/${data.project.id}`);
    } catch {
      setError("Network error while creating project.");
      setSubmitting(false);
    }
  }

  async function handleRunDemo() {
    setError(null);
    setDemoLoading(true);
    try {
      const res = await fetch("/api/projects/demo", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to start demo.");
        setDemoLoading(false);
        return;
      }
      router.push(`/dashboard/projects/${data.project.id}`);
    } catch {
      setError("Network error while starting demo.");
      setDemoLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="relative flex flex-col gap-3 rounded-[18px] border border-[var(--line)] bg-[var(--card)] p-4 shadow-[0_20px_50px_-30px_rgba(0,0,0,0.7)]"
    >
      <span className="cm-beam" />

      {/* Card Header */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-2">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#53FC18]/15 text-[#53FC18]">
            <Scissors className="h-3.5 w-3.5" />
          </span>
          <div>
            <h2 className="font-display text-[16px] font-semibold text-white">
              New Clipping Project
            </h2>
            <p className="text-xs text-[var(--soft)]">
              Upload a recording or paste a Kick, Twitch, YouTube, or Rumble link
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunDemo}
          disabled={demoLoading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#53FC18]/50 hover:text-[#53FC18] disabled:opacity-50"
        >
          {demoLoading && <Loader2 className="h-3 w-3 animate-spin" />}
          1-Click Kick Demo
        </button>
      </div>

      {/* Dropzone */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") fileInputRef.current?.click();
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          const dropped = e.dataTransfer.files?.[0];
          if (dropped) {
            setFile(dropped);
            setSourceUrl("");
          }
        }}
        className={`cm-zone group relative z-10 grid min-h-[146px] cursor-pointer place-items-center overflow-hidden rounded-[12px] border border-dashed border-white/10 bg-[var(--stage)] p-5 text-center transition-all ${
          dragOver ? "scale-[0.99] border-[#53FC18] ring-1 ring-[#53FC18]" : "hover:border-white/20"
        }`}
        style={{
          backgroundImage:
            "radial-gradient(460px circle at var(--mx, 50%) var(--my, 40%), rgba(83, 252, 24, 0.10), transparent 52%)",
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,video/webm,video/x-matroska"
          className="hidden"
          onChange={(e) => {
            const picked = e.target.files?.[0] ?? null;
            setFile(picked);
            if (picked) setSourceUrl("");
          }}
        />

        {file ? (
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <span className="rounded-full border border-[#53FC18]/40 bg-zinc-950/90 px-4 py-1.5 text-xs font-medium text-white">
              {file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFile(null);
              }}
              className="text-xs text-[var(--soft)] underline underline-offset-4 hover:text-white"
            >
              Clear file
            </button>
          </div>
        ) : (
          <div className="relative z-10 flex flex-col items-center">
            <div className="mb-2.5 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/[0.03] transition group-hover:border-[#53FC18]/50">
              <Upload className="h-4 w-4 text-zinc-200" />
            </div>
            <span className="text-sm font-medium text-zinc-100">
              Drop a video here or click to browse
            </span>
            <span className="mt-0.5 text-xs text-[var(--soft)]">
              MP4, MOV, MKV, WebM · Auto-reframes facecam &amp; gameplay to 9:16
            </span>
          </div>
        )}
      </div>

      {/* URL Input Row */}
      <div className="relative z-10">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="url"
            value={sourceUrl}
            onChange={(e) => {
              setSourceUrl(e.target.value);
              if (e.target.value.trim()) setFile(null);
            }}
            placeholder="Paste Kick, Twitch, YouTube, or Rumble VOD link…"
            className="h-11 flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none transition focus:border-[#53FC18] focus:ring-2 focus:ring-[#53FC18]/20"
          />
          <button
            type="submit"
            disabled={!canSubmit || submitting}
            className="cm-go h-11 shrink-0 px-5 text-sm disabled:opacity-40"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Starting…
              </>
            ) : (
              <>
                <span>Generate Clips</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
        {detectedPlatform && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#53FC18]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#53FC18]">
            <Radio className="h-3 w-3" />
            {detectedPlatform.displayLabel}
            {detectedPlatform.isLive ? " · LIVE" : ""}
          </div>
        )}
      </div>

      {error && (
        <div className="relative z-10 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Compact Settings Row */}
      <div className="relative z-10 grid grid-cols-2 gap-2.5 pt-1 sm:grid-cols-4">
        <label className="grid gap-1 text-[11.5px] font-medium text-[var(--soft)]">
          AI Memes
          <select
            value={memeIntensity}
            onChange={(e) => setMemeIntensity(e.target.value as MemeIntensity)}
            className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white outline-none focus:border-[#53FC18]"
          >
            <option value="viral">Viral (1–3)</option>
            <option value="subtle">Subtle (1)</option>
            <option value="off">Off</option>
          </select>
        </label>

        <label className="grid gap-1 text-[11.5px] font-medium text-[var(--soft)]">
          Layout
          <select
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value as LayoutMode)}
            className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white outline-none focus:border-[#53FC18]"
          >
            <option value="auto">Auto-detect</option>
            <option value="facecam_gameplay">Facecam + Game</option>
            <option value="single_track">Speaker track</option>
            <option value="split_duo">2-Speaker split</option>
            <option value="fill_blur">Blur fill</option>
          </select>
        </label>

        <label className="grid gap-1 text-[11.5px] font-medium text-[var(--soft)]">
          Clip Count
          <select
            value={targetClipCount}
            onChange={(e) => setTargetClipCount(Number(e.target.value))}
            className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white outline-none focus:border-[#53FC18]"
          >
            <option value={2}>Top 2</option>
            <option value={3}>Top 3</option>
            <option value={5}>Top 5</option>
            <option value={8}>Top 8</option>
          </select>
        </label>

        <label className="grid gap-1 text-[11.5px] font-medium text-[var(--soft)]">
          Captions
          <select
            value={captionPreset}
            onChange={(e) => setCaptionPreset(e.target.value as CaptionPresetId)}
            className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white outline-none focus:border-[#53FC18]"
          >
            {Object.values(CAPTION_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label className="col-span-2 grid gap-1 text-[11.5px] font-medium text-[var(--soft)] sm:col-span-4">
          Topic / Moment Focus (optional)
          <input
            type="text"
            value={topicPrompt}
            onChange={(e) => setTopicPrompt(e.target.value)}
            placeholder="e.g. funniest rage moments, clutches, or roasts"
            className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-xs text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
          />
        </label>
      </div>
    </form>
  );
}
