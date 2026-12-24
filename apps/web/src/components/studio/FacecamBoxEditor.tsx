"use client";

import { useRef, useState } from "react";
import { Move, RotateCcw } from "lucide-react";

export interface NormalizedBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const CORNER_PRESETS: Array<{ label: string; box: NormalizedBox }> = [
  { label: "Top-Right", box: { x: 0.71, y: 0.03, w: 0.26, h: 0.31 } },
  { label: "Bottom-Right", box: { x: 0.71, y: 0.65, w: 0.26, h: 0.31 } },
  { label: "Top-Left", box: { x: 0.03, y: 0.03, w: 0.26, h: 0.31 } },
  { label: "Bottom-Left", box: { x: 0.03, y: 0.65, w: 0.26, h: 0.31 } },
];

export function FacecamBoxEditor({
  frameUrl,
  box,
  onChange,
}: {
  frameUrl: string;
  box: NormalizedBox;
  onChange: (next: NormalizedBox) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragOffset = useRef({ dx: 0, dy: 0 });
  const [imgError, setImgError] = useState(false);

  function clampBox(next: NormalizedBox): NormalizedBox {
    const w = Math.max(0.12, Math.min(0.6, Number(next.w.toFixed(3))));
    const h = Math.max(0.14, Math.min(0.65, Number(next.h.toFixed(3))));
    const x = Math.max(0, Math.min(1 - w, Number(next.x.toFixed(3))));
    const y = Math.max(0, Math.min(1 - h, Number(next.y.toFixed(3))));
    return { x, y, w, h };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    dragOffset.current = { dx: px - box.x, dy: py - box.y };
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    onChange(
      clampBox({
        ...box,
        x: px - dragOffset.current.dx,
        y: py - dragOffset.current.dy,
      })
    );
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-200">
          Drag green box over the streamer&apos;s webcam (16:9 Source Frame)
        </span>
        <div className="flex flex-wrap gap-1.5">
          {CORNER_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange(p.box)}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:border-[#53FC18]/60 hover:text-white"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {/* 16:9 Canvas */}
      <div
        ref={containerRef}
        className="relative aspect-video w-full select-none overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950"
      >
        {!imgError ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={frameUrl}
            alt="Source stream frame"
            onError={() => setImgError(true)}
            draggable={false}
            className="h-full w-full object-cover opacity-90"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-900 to-zinc-950 text-xs text-zinc-500">
            16:9 Stream Canvas (position webcam crop box)
          </div>
        )}

        {/* Draggable Facecam Box */}
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{
            left: `${box.x * 100}%`,
            top: `${box.y * 100}%`,
            width: `${box.w * 100}%`,
            height: `${box.h * 100}%`,
          }}
          className="absolute cursor-grab rounded-lg border-2 border-[#53FC18] bg-[#53FC18]/20 shadow-lg active:cursor-grabbing"
        >
          <div className="flex items-center gap-1 rounded-br bg-[#53FC18] px-1.5 py-0.5 text-[10px] font-bold text-zinc-950 w-fit">
            <Move className="h-2.5 w-2.5" /> FACECAM
          </div>
        </div>
      </div>

      {/* Precision Size Sliders */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
        <div>
          <label className="mb-1 flex justify-between text-[11px] text-zinc-400">
            <span>Box Width</span>
            <span className="font-mono text-zinc-200">{Math.round(box.w * 100)}%</span>
          </label>
          <input
            type="range"
            min={0.14}
            max={0.55}
            step={0.01}
            value={box.w}
            onChange={(e) => onChange(clampBox({ ...box, w: Number(e.target.value) }))}
            className="w-full accent-[#53FC18]"
          />
        </div>
        <div>
          <label className="mb-1 flex justify-between text-[11px] text-zinc-400">
            <span>Box Height</span>
            <span className="font-mono text-zinc-200">{Math.round(box.h * 100)}%</span>
          </label>
          <input
            type="range"
            min={0.16}
            max={0.60}
            step={0.01}
            value={box.h}
            onChange={(e) => onChange(clampBox({ ...box, h: Number(e.target.value) }))}
            className="w-full accent-[#53FC18]"
          />
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-zinc-500">
        <span>
          Coords: x={Math.round(box.x * 100)}%, y={Math.round(box.y * 100)}%, w=
          {Math.round(box.w * 100)}%, h={Math.round(box.h * 100)}%
        </span>
        <button
          type="button"
          onClick={() => onChange({ x: 0.72, y: 0.04, w: 0.25, h: 0.30 })}
          className="inline-flex items-center gap-1 text-zinc-400 hover:text-white"
        >
          <RotateCcw className="h-3 w-3" /> Reset
        </button>
      </div>
    </div>
  );
}
