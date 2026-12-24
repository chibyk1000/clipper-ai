"use client";

import { useState } from "react";
import { SmilePlus, UploadCloud, Loader2, Tag } from "lucide-react";
import type { MemeCategory, MemeInsertMode } from "@clipper/shared";

export interface MemeRow {
  id: string;
  title: string;
  category: string;
  insertMode: string;
  durationMs: number;
  tags: string[];
  videoUrl: string | null;
  thumbnailUrl: string | null;
  isCustom: boolean;
}

const CATEGORIES = ["all", "shock", "fail", "roast", "cap", "awkward", "hype"] as const;

export function MemeLibraryClient({ initialMemes }: { initialMemes: MemeRow[] }) {
  const [memes, setMemes] = useState<MemeRow[]>(initialMemes);
  const [filter, setFilter] = useState<string>("all");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<MemeCategory>("shock");
  const [insertMode, setInsertMode] = useState<MemeInsertMode>("cutaway_full");
  const [tagsRaw, setTagsRaw] = useState("shock, reaction, viral");
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const visible = filter === "all" ? memes : memes.filter((m) => m.category === filter);

  async function handleUploadMeme(e: React.FormEvent) {
    e.preventDefault();
    if (!file) {
      setError("Please pick a short MP4/WEBM meme clip (1–5s).");
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("kind", "meme");
      const upRes = await fetch("/api/uploads", { method: "POST", body: fd });
      const upData = await upRes.json();
      if (!upRes.ok) {
        setError(upData.error ?? "Upload failed.");
        return;
      }

      const tags = tagsRaw
        .split(",")
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      const createRes = await fetch("/api/memes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          insertMode,
          videoR2Key: upData.key,
          tags,
        }),
      });
      const createData = await createRes.json();
      if (!createRes.ok) {
        setError(createData.error ?? "Failed to save meme.");
        return;
      }
      setMemes((prev) => [createData.meme, ...prev]);
      setTitle("");
      setFile(null);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Upload Custom Meme Pack Form */}
      <form
        onSubmit={handleUploadMeme}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <UploadCloud className="h-4 w-4 text-[#53FC18]" />
          Upload Custom Meme Clip (Auto-Embedded for AI Meme Director)
        </div>
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-4">
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Meme Title (e.g. Bruh Sound)"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as MemeCategory)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="shock">Shock / Wait What</option>
            <option value="fail">Fail / Wasted</option>
            <option value="roast">Roast / Emotional Damage</option>
            <option value="cap">Cap / Lying</option>
            <option value="awkward">Awkward / Crickets</option>
            <option value="hype">Hype / W Clip</option>
          </select>
          <select
            value={insertMode}
            onChange={(e) => setInsertMode(e.target.value as MemeInsertMode)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            <option value="cutaway_full">Full-Screen Cutaway</option>
            <option value="greenscreen_chroma">Green-Screen Overlay (#00FF00)</option>
            <option value="pip_overlay">Picture-in-Picture Box</option>
          </select>
          <input
            type="text"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
            placeholder="Tags (comma separated)"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-xs text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-zinc-700"
          />
          <button
            type="submit"
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-xl bg-[#53FC18] px-4 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SmilePlus className="h-3.5 w-3.5" />}
            Add to Meme Library
          </button>
        </div>
      </form>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            onClick={() => setFilter(cat)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
              filter === cat
                ? "bg-[#53FC18] text-zinc-950"
                : "border border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Grid */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((m) => (
          <div
            key={m.id}
            className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/40"
          >
            <div className="aspect-video bg-black">
              {m.videoUrl ? (
                <video
                  src={m.videoUrl}
                  poster={m.thumbnailUrl ?? undefined}
                  controls
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                  No preview
                </div>
              )}
            </div>
            <div className="p-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-bold text-white">{m.title}</h3>
                <span className="rounded bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-300">
                  {m.category}
                </span>
              </div>
              <div className="mt-1.5 text-xs text-zinc-400">
                {m.insertMode.replace("_", " ")} · {(m.durationMs / 1000).toFixed(1)}s
                {m.isCustom && <span className="ml-2 text-[#53FC18]">• Custom</span>}
              </div>
              {m.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1">
                  {m.tags.slice(0, 5).map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300"
                    >
                      <Tag className="h-2.5 w-2.5" /> {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
