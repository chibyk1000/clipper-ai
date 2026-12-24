"use client";

import { useEffect, useState } from "react";
import {
  Sparkles,
  Image as ImageIcon,
  Video,
  Loader2,
  Download,
  SmilePlus,
  Wand2,
  Zap,
  X,
} from "lucide-react";
import { GENERATIVE_MODELS, type GenerativeModelSpec } from "@clipper/shared";

export interface GenerationRow {
  id: string;
  modelId: string;
  kind: string;
  prompt: string;
  resolution: string;
  aspectRatio: string;
  durationSeconds: number | null;
  outputR2Key: string | null;
  outputUrl: string | null;
  thumbnailUrl: string | null;
  providerUsed: string | null;
  creditCost: number;
  status: string;
  errorMessage: string | null;
  createdAt: string;
}

export function AiStudioClient({ initialGenerations }: { initialGenerations: GenerationRow[] }) {
  const [generations, setGenerations] = useState<GenerationRow[]>(initialGenerations);
  const [selectedModel, setSelectedModel] = useState<GenerativeModelSpec>(GENERATIVE_MODELS[0]);
  const [prompt, setPrompt] = useState("");
  const [resolution, setResolution] = useState(GENERATIVE_MODELS[0].defaultResolution);
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9" | "1:1">("9:16");
  const [durationSeconds, setDurationSeconds] = useState(5);
  const [refImage, setRefImage] = useState<{ key: string; url: string; label: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [promotingId, setPromotingId] = useState<string | null>(null);

  const hasActive = generations.some((g) => g.status === "queued" || g.status === "generating");

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(async () => {
      const res = await fetch("/api/studio/generate", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setGenerations(data.generations);
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActive]);

  function pickModel(m: GenerativeModelSpec) {
    setSelectedModel(m);
    setResolution(m.defaultResolution);
    if (!m.supportsImageToVideo) setRefImage(null);
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!prompt.trim()) return;
    setSubmitting(true);
    setNotice(null);
    try {
      const res = await fetch("/api/studio/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          modelId: selectedModel.id,
          prompt: prompt.trim(),
          resolution,
          aspectRatio,
          durationSeconds,
          referenceImageKey: selectedModel.supportsImageToVideo ? refImage?.key : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Generation failed.");
        return;
      }
      setGenerations((prev) => [data.generation, ...prev]);
      setPrompt("");
      setNotice(`Queued ${selectedModel.name} (${resolution}) generation!`);
    } finally {
      setSubmitting(false);
    }
  }

  function animateImageAsVideo(g: GenerationRow) {
    if (!g.outputR2Key || !g.outputUrl) return;
    const wan = GENERATIVE_MODELS.find((m) => m.id === "wan-2.2") ?? GENERATIVE_MODELS[1];
    setSelectedModel(wan);
    setResolution(wan.defaultResolution);
    setRefImage({ key: g.outputR2Key, url: g.outputUrl, label: g.prompt.slice(0, 42) });
    setPrompt(`Cinematic camera motion animating: ${g.prompt}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handlePromoteToMeme(id: string) {
    setPromotingId(id);
    setNotice(null);
    try {
      const res = await fetch(`/api/studio/generate/${id}/promote-meme`, { method: "POST" });
      if (res.ok) {
        setNotice("Added to your AI Meme Library! The AI Meme Director can now insert it into your clips.");
      }
    } finally {
      setPromotingId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Multi-Model Picker Hub */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {GENERATIVE_MODELS.map((m) => {
          const active = selectedModel.id === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => pickModel(m)}
              className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                active
                  ? "border-[#53FC18] bg-zinc-900 shadow-lg shadow-[#53FC18]/10"
                  : "border-zinc-800 bg-zinc-900/40 hover:border-zinc-700"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-zinc-400">
                    {m.kind === "image" ? (
                      <ImageIcon className="h-3 w-3 text-[#53FC18]" />
                    ) : (
                      <Video className="h-3 w-3 text-violet-400" />
                    )}
                    {m.vendor}
                  </span>
                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold text-[#53FC18]">
                    {m.defaultResolution}
                  </span>
                </div>
                <div className="mt-2 text-sm font-bold text-white">{m.name}</div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                  {m.description}
                </p>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-zinc-800/80 pt-2 text-[11px]">
                <span className="text-zinc-500">{m.badge}</span>
                <span className="inline-flex items-center gap-0.5 font-bold text-white">
                  <Zap className="h-3 w-3 text-[#53FC18]" /> {m.creditCost} cr
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Prompt & Generation Composer */}
      <form
        onSubmit={handleGenerate}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Sparkles className="h-4 w-4 text-[#53FC18]" />
            Generate with {selectedModel.name} ({resolution})
          </div>
          <span className="text-xs text-zinc-400">
            Cost: <strong className="text-white">{selectedModel.creditCost} credits</strong>
          </span>
        </div>

        {notice && (
          <div className="rounded-xl border border-[#53FC18]/40 bg-[#53FC18]/10 px-4 py-2.5 text-xs font-medium text-[#53FC18]">
            {notice}
          </div>
        )}

        {refImage && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3.5 py-2 text-xs">
            <div className="flex items-center gap-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={refImage.url} alt="Reference" className="h-10 w-10 rounded object-cover" />
              <div>
                <div className="font-bold text-violet-200">Image-to-Video Reference Frame Attached</div>
                <div className="text-[11px] text-zinc-400">{refImage.label}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRefImage(null)}
              className="rounded p-1 text-zinc-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <textarea
          rows={3}
          required
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            selectedModel.kind === "image"
              ? "Describe your 2K thumbnail, hook artwork, or scene frame (e.g. Shocked esports streamer under neon green studio lights, ultra-detailed 2K)..."
              : "Describe your cinematic B-roll or custom AI meme cutaway (e.g. Dramatic slow-motion explosion behind a stunned gamer chair, neon lighting, 9:16 vertical)..."
          }
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
            >
              {selectedModel.supportedResolutions.map((r) => (
                <option key={r} value={r}>
                  Resolution: {r}
                </option>
              ))}
            </select>

            <select
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as "9:16" | "16:9" | "1:1")}
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
            >
              <option value="9:16">9:16 Vertical (Shorts/TikTok)</option>
              <option value="16:9">16:9 Landscape (YouTube)</option>
              <option value="1:1">1:1 Square</option>
            </select>

            {selectedModel.kind === "video" && (
              <select
                value={durationSeconds}
                onChange={(e) => setDurationSeconds(Number(e.target.value))}
                className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-semibold text-white"
              >
                <option value={3}>3 seconds (Meme Cutaway)</option>
                <option value={5}>5 seconds (B-Roll)</option>
                <option value={8}>8 seconds (Scene)</option>
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-[#53FC18] px-5 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-[#53FC18]/15 transition hover:brightness-110 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />}
            Generate {selectedModel.kind === "image" ? "2K Image" : "AI Video"}
          </button>
        </div>
      </form>

      {/* Generations Gallery */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-white">Recent AI Generations ({generations.length})</h2>
        {generations.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
            No AI generations yet. Pick Nano Banana Pro/2 (2K), Seedance 2.5 (480p), Kling 4.0 (720p), or Wan 3 above!
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {generations.map((g) => (
              <div
                key={g.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/40"
              >
                <div className="relative aspect-[9/12] bg-black">
                  {g.status === "completed" && g.outputUrl ? (
                    g.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={g.outputUrl} alt={g.prompt} className="h-full w-full object-contain" />
                    ) : (
                      <video
                        src={g.outputUrl}
                        poster={g.thumbnailUrl ?? undefined}
                        controls
                        playsInline
                        className="h-full w-full object-contain"
                      />
                    )
                  ) : g.status === "failed" ? (
                    <div className="flex h-full items-center justify-center p-4 text-center text-xs text-rose-300">
                      Failed: {g.errorMessage || "Generation error"}
                    </div>
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-3 p-4 text-center text-xs text-zinc-400">
                      <Loader2 className="h-6 w-6 animate-spin text-[#53FC18]" />
                      <span>Generating with {g.modelId}...</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch(`/api/studio/generate/${g.id}/cancel`, { method: "POST" });
                          setGenerations((prev) =>
                            prev.map((item) =>
                              item.id === g.id
                                ? { ...item, status: "failed", errorMessage: "Stopped by user" }
                                : item
                            )
                          );
                        }}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                      >
                        Stop
                      </button>
                    </div>
                  )}

                  <div className="absolute left-2.5 top-2.5 flex gap-1.5">
                    <span className="rounded bg-zinc-950/85 px-2 py-0.5 text-[10px] font-bold uppercase text-[#53FC18]">
                      {g.modelId}
                    </span>
                    <span className="rounded bg-zinc-950/85 px-2 py-0.5 text-[10px] font-semibold text-zinc-200">
                      {g.resolution}
                    </span>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-4 space-y-3">
                  <p className="line-clamp-2 text-xs text-zinc-300">{g.prompt}</p>
                  {g.status === "completed" && g.outputUrl && (
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={g.outputUrl}
                        download={`${g.modelId}-${g.id.slice(0, 6)}.${g.kind === "image" ? "png" : "mp4"}`}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-zinc-800 py-1.5 text-[11px] font-semibold text-white hover:bg-zinc-700"
                      >
                        <Download className="h-3 w-3" /> Save
                      </a>
                      {g.kind === "image" ? (
                        <button
                          type="button"
                          onClick={() => animateImageAsVideo(g)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600 py-1.5 text-[11px] font-bold text-white hover:bg-violet-500"
                        >
                          <Video className="h-3 w-3" /> Animate → Video
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={promotingId === g.id}
                          onClick={() => handlePromoteToMeme(g.id)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#53FC18]/15 py-1.5 text-[11px] font-bold text-[#53FC18] hover:bg-[#53FC18]/25"
                        >
                          <SmilePlus className="h-3 w-3" /> To Meme Library
                        </button>
                      )}
                    </div>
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
