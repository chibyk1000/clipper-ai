"use client";

import { useState } from "react";
import { Palette, Plus, Trash2, Star, Loader2 } from "lucide-react";
import { CAPTION_PRESETS, type CaptionPresetId } from "@clipper/shared";

interface BrandKitRow {
  id: string;
  name: string;
  primaryColor: string;
  highlightColor: string;
  captionPresetId: string;
  watermarkText: string | null;
  isDefault: boolean;
}

export function BrandKitsClient({ initialKits }: { initialKits: BrandKitRow[] }) {
  const [kits, setKits] = useState<BrandKitRow[]>(initialKits);
  const [name, setName] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#FFFFFF");
  const [highlightColor, setHighlightColor] = useState("#53FC18");
  const [captionPresetId, setCaptionPresetId] = useState<CaptionPresetId>("streamer_neon");
  const [watermarkText, setWatermarkText] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [saving, setSaving] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      const res = await fetch("/api/brand-kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          primaryColor,
          highlightColor,
          captionPresetId,
          watermarkText: watermarkText.trim(),
          isDefault,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setKits((prev) => {
          const reset = isDefault ? prev.map((k) => ({ ...k, isDefault: false })) : prev;
          return [data.brandKit, ...reset];
        });
        setName("");
        setWatermarkText("");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSetDefault(id: string) {
    const res = await fetch("/api/brand-kits", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      setKits((prev) => prev.map((k) => ({ ...k, isDefault: k.id === id })));
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/brand-kits?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setKits((prev) => prev.filter((k) => k.id !== id));
    }
  }

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Palette className="h-4 w-4 text-[#53FC18]" />
          Create Brand Kit (Auto-Applied to New Exports)
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Kit Name (e.g. Main Kick Brand)"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <select
            value={captionPresetId}
            onChange={(e) => setCaptionPresetId(e.target.value as CaptionPresetId)}
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white"
          >
            {Object.values(CAPTION_PRESETS).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={watermarkText}
            onChange={(e) => setWatermarkText(e.target.value)}
            placeholder="Custom watermark (e.g. @yourhandle)"
            className="rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2 text-sm text-white outline-none focus:border-[#53FC18]"
          />
          <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5">
            <label className="flex items-center gap-1.5 text-xs text-zinc-400">
              Text
              <input
                type="color"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-zinc-400">
              Accent
              <input
                type="color"
                value={highlightColor}
                onChange={(e) => setHighlightColor(e.target.value)}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent"
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="accent-[#53FC18]"
            />
            Set as default workspace Brand Kit
          </label>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#53FC18] px-4 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Save Brand Kit
          </button>
        </div>
      </form>

      {kits.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-500">
          No Brand Kits yet. Create one above to apply your caption style and custom handle watermark automatically.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {kits.map((kit) => (
            <div
              key={kit.id}
              className={`rounded-2xl border p-5 space-y-4 ${
                kit.isDefault
                  ? "border-[#53FC18]/60 bg-zinc-900"
                  : "border-zinc-800 bg-zinc-900/40"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-bold text-white">{kit.name}</h3>
                  <div className="mt-1 text-xs text-zinc-400">
                    Caption: {kit.captionPresetId.replace("_", " ")}
                  </div>
                </div>
                {kit.isDefault && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#53FC18]/15 px-2.5 py-0.5 text-[10px] font-bold text-[#53FC18]">
                    <Star className="h-3 w-3 fill-current" /> Default
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
                <span
                  className="h-6 w-6 rounded-full border border-zinc-700"
                  style={{ backgroundColor: kit.primaryColor }}
                  title="Primary Text"
                />
                <span
                  className="h-6 w-6 rounded-full border border-zinc-700"
                  style={{ backgroundColor: kit.highlightColor }}
                  title="Highlight Accent"
                />
                <span className="text-xs font-medium text-zinc-300">
                  {kit.watermarkText ? `Watermark: ${kit.watermarkText}` : "Clean export (no watermark)"}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1">
                {!kit.isDefault ? (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(kit.id)}
                    className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
                  >
                    Set Default
                  </button>
                ) : (
                  <span className="text-[11px] text-zinc-500">Applied automatically</span>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(kit.id)}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
