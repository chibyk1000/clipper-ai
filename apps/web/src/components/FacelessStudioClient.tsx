"use client";

import { useEffect, useState } from "react";
import { Clapperboard, Sparkles, Loader2, Download, Mic } from "lucide-react";
import {
  CAPTION_PRESETS,
  FACELESS_TEMPLATES,
  type CaptionPresetId,
  type FacelessTemplate,
} from "@clipper/shared";

interface FacelessShortRow {
  id: string;
  title: string;
  template: string;
  topicOrScript: string;
  generatedScript: string | null;
  videoModelId: string;
  voicePreset: string;
  captionPreset: string;
  durationSeconds: number;
  videoUrl: string | null;
  thumbnailUrl: string | null;
  status: string;
  progress: number;
  stageMessage: string | null;
  errorMessage: string | null;
}

export function FacelessStudioClient({ initialShorts }: { initialShorts: FacelessShortRow[] }) {
  const [shorts, setShorts] = useState<FacelessShortRow[]>(initialShorts);
  const [template, setTemplate] = useState<FacelessTemplate>("video_story");
  const [title, setTitle] = useState("");
  const [topicOrScript, setTopicOrScript] = useState("");
  const [videoModelId, setVideoModelId] = useState<
    "wan-2.2" | "ltx-video" | "seedance-2.5" | "kling-4.0" | "wan-3"
  >("wan-2.2");
  const [voicePreset, setVoicePreset] = useState<"hype_male" | "story_narrator" | "calm_female" | "meme_chaotic">("hype_male");
  const [captionPreset, setCaptionPreset] = useState<CaptionPresetId>("hormozi_pop");
  const [durationSeconds, setDurationSeconds] = useState(18);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasActive = shorts.some((s) => s.status !== "completed" && s.status !== "failed");

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(async () => {
      const res = await fetch("/api/faceless", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setShorts(data.shorts);
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActive]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/faceless", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "Viral Faceless Short",
          template,
          topicOrScript: topicOrScript.trim(),
          videoModelId,
          imageModelId: "flux-schnell",
          voicePreset,
          captionPreset,
          durationSeconds,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to start faceless short");
        return;
      }
      setShorts((prev) => [data.short, ...prev]);
      setTitle("");
      setTopicOrScript("");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Viblo-style 5 Faceless Templates */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {FACELESS_TEMPLATES.map((tpl) => {
          const active = template === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                setTemplate(tpl.id);
                setVideoModelId(tpl.recommendedModel);
              }}
              className={`rounded-2xl border p-4 text-left transition ${
                active
                  ? "border-[#53FC18] bg-zinc-900 shadow-lg shadow-[#53FC18]/10"
                  : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
              }`}
            >
              <div className="text-sm font-bold text-white">{tpl.name}</div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-400">{tpl.tagline}</p>
            </button>
          );
        })}
      </div>

      {/* Faceless Creator Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Clapperboard className="h-4 w-4 text-[#53FC18]" />
            Build Automated Faceless Short (6 credits)
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Short Title (e.g. Top 5 Craziest Kick Stream Moments of 2026)"
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm text-white outline-none focus:border-[#53FC18]"
        />

        <textarea
          rows={3}
          required
          value={topicOrScript}
          onChange={(e) => setTopicOrScript(e.target.value)}
          placeholder="Enter a topic or paste your script — AI writes the viral hook, generates Nano Banana + Seedance/Kling/Wan scenes, records voiceover, and burns animated captions..."
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-white outline-none focus:border-[#53FC18]"
        />

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            value={videoModelId}
            onChange={(e) =>
              setVideoModelId(
                e.target.value as "wan-2.2" | "ltx-video" | "seedance-2.5" | "kling-4.0" | "wan-3"
              )
            }
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
          >
            <option value="wan-2.2">Video: Wan 2.2 5B (Open Source · 720p)</option>
            <option value="ltx-video">Video: LTX-Video (Open Source · Fast 480p)</option>
            <option value="seedance-2.5">Video: Seedance 2.5 (Runware · 480p)</option>
            <option value="kling-4.0">Video: Kling 4.0 (Runware · 720p)</option>
            <option value="wan-3">Video: Wan 3 (Runware · 720p)</option>
          </select>

          <select
            value={voicePreset}
            onChange={(e) =>
              setVoicePreset(e.target.value as "hype_male" | "story_narrator" | "calm_female" | "meme_chaotic")
            }
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
          >
            <option value="hype_male">Voice: Hype Creator</option>
            <option value="story_narrator">Voice: Deep Storyteller</option>
            <option value="calm_female">Voice: Clean Narrator</option>
            <option value="meme_chaotic">Voice: Chaotic Streamer</option>
          </select>

          <select
            value={captionPreset}
            onChange={(e) => setCaptionPreset(e.target.value as CaptionPresetId)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
          >
            {Object.values(CAPTION_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                Captions: {p.name}
              </option>
            ))}
          </select>

          <select
            value={durationSeconds}
            onChange={(e) => setDurationSeconds(Number(e.target.value))}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
          >
            <option value={15}>Length: 15s</option>
            <option value={18}>Length: 18s</option>
            <option value={30}>Length: 30s</option>
            <option value={45}>Length: 45s</option>
          </select>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-[#53FC18] px-5 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-[#53FC18]/15 hover:brightness-110 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Generate Faceless Short
          </button>
        </div>
      </form>

      {/* Rendered Faceless Shorts */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-white">Your Faceless Shorts ({shorts.length})</h2>
        {shorts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            No faceless shorts yet. Pick a Viblo template above and generate your first automated vertical video!
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {shorts.map((s) => (
              <div
                key={s.id}
                className="grid gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4 sm:grid-cols-[190px_1fr]"
              >
                <div className="aspect-[9/16] overflow-hidden rounded-xl border border-zinc-800 bg-black">
                  {s.status === "completed" && s.videoUrl ? (
                    <video
                      src={s.videoUrl}
                      poster={s.thumbnailUrl ?? undefined}
                      controls
                      playsInline
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center p-3 text-center text-xs text-zinc-400">
                      {s.status === "failed" ? (
                        <span className="text-rose-300">{s.errorMessage || "Render failed"}</span>
                      ) : (
                        <>
                          <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#53FC18]" />
                          <span>{s.progress}%</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch(`/api/faceless/${s.id}/cancel`, { method: "POST" });
                              setShorts((prev) =>
                                prev.map((item) =>
                                  item.id === s.id
                                    ? {
                                        ...item,
                                        status: "failed",
                                        stageMessage: "Stopped by user",
                                        errorMessage: "Stopped by user",
                                      }
                                    : item
                                )
                              );
                            }}
                            className="mt-2.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                          >
                            Stop
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-bold uppercase">
                      <span className="rounded bg-[#53FC18]/15 px-2 py-0.5 text-[#53FC18]">
                        {s.template.replace("_", " ")}
                      </span>
                      <span className="rounded bg-violet-500/20 px-2 py-0.5 text-violet-300">
                        {s.videoModelId}
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded bg-zinc-800 px-2 py-0.5 text-zinc-300">
                        <Mic className="h-2.5 w-2.5" /> {s.voicePreset.replace("_", " ")}
                      </span>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-white">{s.title}</h3>
                    <p className="mt-1 text-xs text-zinc-400">
                      {s.generatedScript || s.stageMessage || s.topicOrScript}
                    </p>
                  </div>

                  {s.status === "completed" && s.videoUrl && (
                    <a
                      href={s.videoUrl}
                      download={`${s.title.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.mp4`}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#53FC18] py-2 text-xs font-bold text-zinc-950 hover:brightness-110"
                    >
                      <Download className="h-3.5 w-3.5" /> Download 1080×1920 MP4
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
