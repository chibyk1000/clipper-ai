"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Radio, Upload } from "lucide-react";
import {
  CAPTION_PRESETS,
  parseStreamOrVideoUrl,
  type CaptionPresetId,
  type LayoutMode,
  type MemeIntensity,
} from "@clipper/shared";

const FLIP_PHRASES = [
  "hold attention",
  "stop the scroll",
  "drop AI memes",
  "go viral",
];

export function CreateProjectForm() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);

  const [flipIdx, setFlipIdx] = useState(0);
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

  // ClipMint flipping hero phrase
  useEffect(() => {
    const id = setInterval(() => {
      setFlipIdx((i) => (i + 1) % FLIP_PHRASES.length);
    }, 2600);
    return () => clearInterval(id);
  }, []);

  // ClipMint soft cursor-following aurora behind hero
  useEffect(() => {
    const el = heroRef.current;
    if (!el) return;
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--ax", `${((e.clientX - r.left) / r.width) * 100}%`);
      el.style.setProperty("--ay", `${((e.clientY - r.top) / r.height) * 100}%`);
    };
    el.addEventListener("pointermove", onMove, { passive: true });
    return () => el.removeEventListener("pointermove", onMove);
  }, []);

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
          title: file ? file.name.replace(/\.[^.]+$/, "") : undefined,
          sourceUrl: !file && sourceUrl.trim() ? sourceUrl.trim() : undefined,
          uploadedR2Key,
          settings: {
            targetClipCount,
            layoutMode,
            memeIntensity,
            captionPreset,
            topicPrompt: topicPrompt.trim() || undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not start clipping project.");
        setSubmitting(false);
        return;
      }
      router.push(`/dashboard/projects/${data.project.id}`);
    } catch {
      setError("Network error while creating project.");
    } finally {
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
        setError(data.error ?? "Could not start demo project.");
        return;
      }
      router.push(`/dashboard/projects/${data.project.id}`);
    } catch {
      setError("Network error while creating demo stream.");
    } finally {
      setDemoLoading(false);
    }
  }

  return (
    <section
      ref={heroRef}
      className="relative isolate overflow-hidden rounded-[28px] py-8 lg:py-12"
      style={{
        backgroundImage:
          "radial-gradient(600px circle at var(--ax, 65%) var(--ay, 35%), rgba(83, 252, 24, 0.09), transparent 58%), radial-gradient(500px circle at calc(100% - var(--ax, 65%)) calc(100% - var(--ay, 35%)), rgba(139, 92, 246, 0.09), transparent 58%)",
      }}
    >
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* Left: ClipMint Editorial Hero */}
        <div>
          <h1 className="font-display text-[clamp(38px,5vw,62px)] font-light leading-[1.03] tracking-[-0.045em] text-white">
            <span className="cm-rise inline-block">Long stream in.</span>
            <br />
            <span className="font-medium">
              <span className="cm-rise inline-block">Clips that </span>
              <span
                key={flipIdx}
                className="cm-rise inline-block whitespace-nowrap text-[#53FC18]"
              >
                {FLIP_PHRASES[flipIdx]}.
              </span>
            </span>
          </h1>

          <p className="mt-5 max-w-[42ch] text-[16.5px] leading-relaxed text-[var(--soft)]">
            Drop a recording or paste a Kick, Twitch, YouTube, or Rumble stream link. Clipper AI
            finds high-catching moments, reframes facecam &amp; gameplay to 9:16, inserts beat-synced
            memes, and burns animated captions.
          </p>

          {/* ClipMint horizontal connected pipeline flow */}
          <div className="mt-8 flex flex-wrap items-center gap-y-2 text-[13px] text-[var(--soft)]">
            {["Transcribe", "Catch score", "AI memes", "Reframe", "Studio edit", "Export"].map(
              (step, idx) => (
                <span key={step} className="inline-flex items-center">
                  {idx > 0 && <span className="mx-2.5 h-px w-5 bg-[var(--line)]" />}
                  <span className="text-zinc-300">{step}</span>
                </span>
              )
            )}
          </div>

          {/* Quick Studio Mode pills */}
          <div className="mt-7 flex flex-wrap gap-2.5">
            <Link
              href="/dashboard/ai-studio"
              className="cm-pill h-9 px-4 text-xs text-zinc-200"
            >
              AI Studio · Nano Banana / Seedance / Kling / Wan →
            </Link>
            <Link
              href="/dashboard/faceless"
              className="cm-pill h-9 px-4 text-xs text-zinc-200"
            >
              Faceless Shorts →
            </Link>
          </div>
        </div>

        {/* Right: ClipMint Rotating-Beam Dropzone Card */}
        <form
          onSubmit={handleSubmit}
          className="relative grid gap-2.5 rounded-[22px] bg-[var(--card)] p-2.5 shadow-[0_1px_0_var(--line),0_30px_60px_-30px_rgba(0,0,0,0.65)]"
        >
          <span className="cm-beam" />

          {/* Dark Interactive Stage Dropzone */}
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
            className={`cm-zone group relative grid min-h-[210px] cursor-pointer place-items-center overflow-hidden rounded-[14px] bg-[var(--stage)] p-6 text-center transition-transform duration-300 ${
              dragOver ? "scale-[0.985] ring-1 ring-[#53FC18]" : ""
            }`}
            style={{
              backgroundImage:
                "radial-gradient(500px circle at var(--mx, 50%) var(--my, 40%), rgba(83, 252, 24, 0.12), transparent 52%)",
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
              <div className="relative z-10 flex flex-col items-center gap-2">
                <span className="rounded-full border border-white/15 bg-zinc-950/90 px-4 py-2 text-sm font-medium text-white backdrop-blur">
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
              <div className="relative z-10">
                <div className="mx-auto mb-3.5 grid h-[52px] w-[52px] place-items-center rounded-full border border-white/15 transition-all duration-300 group-hover:-translate-y-1 group-hover:border-[#53FC18]/50 group-hover:bg-white/[0.06]">
                  <Upload className="h-[18px] w-[18px] text-zinc-200" />
                </div>
                <b className="block font-display text-[20px] font-medium tracking-tight text-zinc-100">
                  Drop a video
                </b>
                <small className="mt-1 block text-[13px] text-[var(--soft)]">
                  or click to browse · MP4, MOV, MKV, WebM
                </small>
              </div>
            )}
          </div>

          {/* Inline Link Row (ClipMint .linkrow) */}
          <div className="px-2 pt-1">
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => {
                  setSourceUrl(e.target.value);
                  if (e.target.value.trim()) setFile(null);
                }}
                placeholder="…or paste a Kick, Twitch, YouTube, or Rumble link"
                className="h-[44px] flex-1 rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3.5 text-[14.5px] text-white placeholder:text-zinc-500 outline-none transition focus:border-[#53FC18] focus:ring-2 focus:ring-[#53FC18]/20"
              />
            </div>
            {detectedPlatform && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#53FC18]/15 px-2.5 py-0.5 text-[11.5px] font-semibold text-[#53FC18]">
                <Radio className="h-3 w-3" />
                {detectedPlatform.displayLabel}
                {detectedPlatform.isLive ? " · LIVE" : ""}
              </div>
            )}
          </div>

          {error && (
            <div className="mx-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* Compact 3-Column Options Grid (ClipMint .opts) */}
          <div className="grid grid-cols-2 gap-2.5 px-2 pt-1 sm:grid-cols-3">
            <label className="grid gap-1.5 text-[12.5px] font-medium text-[var(--soft)]">
              AI Memes
              <select
                value={memeIntensity}
                onChange={(e) => setMemeIntensity(e.target.value as MemeIntensity)}
                className="h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[13.5px] text-white outline-none focus:border-[#53FC18]"
              >
                <option value="viral">Viral (1–3)</option>
                <option value="subtle">Subtle (1)</option>
                <option value="off">Off</option>
              </select>
            </label>

            <label className="grid gap-1.5 text-[12.5px] font-medium text-[var(--soft)]">
              Layout
              <select
                value={layoutMode}
                onChange={(e) => setLayoutMode(e.target.value as LayoutMode)}
                className="h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[13.5px] text-white outline-none focus:border-[#53FC18]"
              >
                <option value="auto">Auto-detect</option>
                <option value="facecam_gameplay">Facecam + Game</option>
                <option value="single_track">Speaker track</option>
                <option value="split_duo">2-Speaker split</option>
                <option value="fill_blur">Blur fill</option>
              </select>
            </label>

            <label className="grid gap-1.5 text-[12.5px] font-medium text-[var(--soft)]">
              Clips
              <select
                value={targetClipCount}
                onChange={(e) => setTargetClipCount(Number(e.target.value))}
                className="h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[13.5px] text-white outline-none focus:border-[#53FC18]"
              >
                <option value={2}>Top 2</option>
                <option value={3}>Top 3</option>
                <option value={5}>Top 5</option>
                <option value={8}>Top 8</option>
              </select>
            </label>

            <label className="grid gap-1.5 text-[12.5px] font-medium text-[var(--soft)]">
              Caption style
              <select
                value={captionPreset}
                onChange={(e) => setCaptionPreset(e.target.value as CaptionPresetId)}
                className="h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[13.5px] text-white outline-none focus:border-[#53FC18]"
              >
                {Object.values(CAPTION_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="col-span-2 grid gap-1.5 text-[12.5px] font-medium text-[var(--soft)]">
              Find specific moments (optional)
              <input
                type="text"
                value={topicPrompt}
                onChange={(e) => setTopicPrompt(e.target.value)}
                placeholder="e.g. funniest rage moments, fails, and roasts"
                className="h-[42px] rounded-[10px] border border-[var(--line)] bg-[var(--bg)] px-3 text-[13.5px] text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
              />
            </label>
          </div>

          {/* Primary CTA Row (ClipMint .cm-go) */}
          <div className="px-2 pt-2">
            <button
              type="submit"
              disabled={!canSubmit || submitting}
              className="cm-go h-[52px] w-full text-[15.5px] disabled:opacity-40"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Starting AI pipeline…
                </>
              ) : (
                <>
                  <span>Get clips</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>

          {/* Subtle Bottom Helper Row */}
          <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-0.5 text-[13px] text-[var(--soft)]">
            <span>Want to see it run right now?</span>
            <button
              type="button"
              onClick={handleRunDemo}
              disabled={demoLoading}
              className="inline-flex items-center gap-1.5 font-medium text-zinc-200 underline decoration-[var(--line)] underline-offset-4 transition hover:text-[#53FC18] hover:decoration-[#53FC18] disabled:opacity-50"
            >
              {demoLoading && <Loader2 className="h-3 w-3 animate-spin" />}
              Run 1-click Kick stream demo
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
