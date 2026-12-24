"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Filter,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Scissors,
  Settings,
  Trash2,
  Upload,
  XCircle,
  AlertCircle,
} from "lucide-react";
import type { CampaignDraftPlan } from "@clipper/shared";
import type { CampaignItem } from "@/components/CampaignsClient";
import { CreateProjectForm } from "@/components/CreateProjectForm";
import { StopProjectButton } from "@/components/StopProjectButton";
import { DeleteProjectButton } from "@/components/DeleteProjectButton";
import {
  getDefaultWatermarkOffsets,
  getWatermarkAxisMeta,
} from "@/lib/campaign-helpers";

export interface CampaignProjectRow {
  id: string;
  title: string;
  sourceType: string;
  status: string;
  progress: number;
  stageMessage: string | null;
  durationSeconds: number | null;
  clipCount: number;
  createdAt: string;
}

export function CampaignWorkspaceClient({
  initialCampaign,
  initialProjects,
  initialTab = "clips",
}: {
  initialCampaign: CampaignItem;
  initialProjects: CampaignProjectRow[];
  initialTab?: "clips" | "settings";
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"clips" | "settings">(initialTab);
  const [campaign, setCampaign] = useState<CampaignItem>(initialCampaign);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const plan = campaign.draftPlan;
  const isDrafting = campaign.status === "drafting";
  const doRules = plan.doRules && plan.doRules.length > 0 ? plan.doRules : plan.checklist || [];
  const dontRules = plan.dontRules || [];
  const refLinks = plan.referenceLinks || [];

  // Auto-poll while DeepSeek or image generation is running
  useEffect(() => {
    if (!isDrafting) return;
    const timer = setInterval(async () => {
      const res = await fetch(`/api/campaigns/${campaign.id}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setCampaign(data.campaign);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [isDrafting, campaign.id]);

  function patchPlan(patch: Partial<CampaignDraftPlan>) {
    setCampaign((prev) => ({
      ...prev,
      draftPlan: { ...prev.draftPlan, ...patch },
    }));
  }

  async function handleSave(options?: {
    regenerateImage?: boolean;
    redraftWithDeepSeek?: boolean;
    returnToList?: boolean;
  }) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: campaign.name,
          requirementsText: campaign.requirementsText,
          draftPlan: campaign.draftPlan,
          imageModelId: campaign.imageModelId,
          regenerateImage: Boolean(options?.regenerateImage),
          redraftWithDeepSeek: Boolean(options?.redraftWithDeepSeek),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to save campaign settings.");
        return;
      }
      setCampaign(data.campaign);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
      router.refresh();
      if (options?.returnToList) {
        router.push("/dashboard/campaigns");
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadWatermark(file: File) {
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/campaigns/${campaign.id}/asset`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Watermark upload failed.");
        return;
      }
      setCampaign(data.campaign);
      router.refresh();
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteCampaign() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}`, { method: "DELETE" });
      if (res.ok) {
        router.push("/dashboard/campaigns");
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Delete failed.");
      }
    } finally {
      setDeleting(false);
    }
  }

  async function copyText(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  }

  return (
    <div className="space-y-6">
      {/* Campaign Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="flex items-start gap-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--line)] bg-zinc-950">
            {campaign.generatedImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={campaign.generatedImageUrl}
                alt={campaign.name}
                className="h-full w-full object-contain p-1.5"
              />
            ) : (
              <ImageIcon className="h-6 w-6 text-zinc-600" />
            )}
          </div>

          <div>
            <Link
              href="/dashboard/campaigns"
              className="inline-flex items-center gap-1 text-xs text-[var(--soft)] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All Campaigns
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
                {campaign.name}
              </h1>
              <span className="rounded-full bg-[#53FC18]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#53FC18]">
                {plan.brandName}
              </span>
              {isDrafting && (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  DeepSeek analyzing…
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-zinc-400">{plan.summary}</p>
          </div>
        </div>

        {/* Workspace Tab Switcher */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab("clips")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === "clips"
                ? "bg-[#53FC18] text-zinc-950"
                : "border border-[var(--line)] bg-[var(--card)] text-zinc-300 hover:text-white"
            }`}
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>Create Clips ({initialProjects.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setTab("settings")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === "settings"
                ? "bg-white text-zinc-950"
                : "border border-[var(--line)] bg-[var(--card)] text-zinc-300 hover:text-white"
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Campaign Settings</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* TAB 1: CREATE CLIPS & CAMPAIGN PROJECTS */}
      {tab === "clips" && (
        <div className="space-y-6">
          <div className="grid gap-6 xl:grid-cols-12">
            {/* Left: Paste Video Link or Upload Video */}
            <div className="xl:col-span-8">
              <CreateProjectForm
                lockedCampaign={{
                  id: campaign.id,
                  name: campaign.name,
                  badgeText: plan.badgeText,
                  recommendedMinSeconds: plan.recommendedMinSeconds,
                  recommendedMaxSeconds: plan.recommendedMaxSeconds,
                  recommendedLayoutMode: plan.recommendedLayoutMode,
                  recommendedMemeIntensity: plan.recommendedMemeIntensity,
                }}
              />
            </div>

            {/* Right: Campaign Quick Cheat Sheet (Watermark status, Copy Captions, Links, Key Rules) */}
            <div className="space-y-3 xl:col-span-4">
              <div className="rounded-[18px] border border-[var(--line)] bg-[var(--card)] p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-white">
                    Active Campaign Rules
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab("settings")}
                    className="text-[11px] font-medium text-[#53FC18] hover:underline"
                  >
                    Edit settings →
                  </button>
                </div>

                {plan.contentFilter && (
                  <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-2 text-[11.5px] text-amber-200">
                    <Filter className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{plan.contentFilter}</span>
                  </div>
                )}

                {/* Watermark Status */}
                <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-xs">
                  <div>
                    <div className="font-medium text-white">
                      {campaign.generatedImageUrl ? "Watermark Ready" : "No Logo Uploaded Yet"}
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      {(plan.imagePlacement || "bottom_right_watermark").replace(/_/g, " ")} ·{" "}
                      {Math.round((plan.imageOpacity ?? 0.85) * 100)}% opacity
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab("settings")}
                    className="rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] text-zinc-200 hover:border-[#53FC18]/50 hover:text-[#53FC18]"
                  >
                    {campaign.generatedImageUrl ? "Adjust" : "Upload PNG"}
                  </button>
                </div>

                {/* 1-Click Copy Platform Captions */}
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => copyText("quick-cap", plan.captionTemplate || "")}
                    className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[var(--bg)] px-3 py-2 text-xs text-zinc-200 transition hover:border-[#53FC18]/50"
                  >
                    <span>Copy TikTok / Reels Caption</span>
                    {copiedKey === "quick-cap" ? (
                      <Check className="h-3.5 w-3.5 text-[#53FC18]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                  </button>
                  {plan.youtubeTitleTemplate && (
                    <button
                      type="button"
                      onClick={() => copyText("quick-yt", plan.youtubeTitleTemplate || "")}
                      className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[var(--bg)] px-3 py-2 text-xs text-zinc-200 transition hover:border-rose-400/50"
                    >
                      <span>Copy YouTube Shorts Title</span>
                      {copiedKey === "quick-yt" ? (
                        <Check className="h-3.5 w-3.5 text-[#53FC18]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-zinc-400" />
                      )}
                    </button>
                  )}
                </div>

                {/* Brief Links */}
                {refLinks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {refLinks.map((link) => (
                      <a
                        key={link.url}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-violet-500/35 bg-violet-500/10 px-2.5 py-1 text-[11px] font-medium text-violet-200 hover:bg-violet-500/20"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ))}
                  </div>
                )}

                {/* Top Rules Preview */}
                {doRules.length > 0 && (
                  <ul className="space-y-1.5 border-t border-white/[0.06] pt-3 text-[11.5px] text-zinc-300">
                    {doRules.slice(0, 4).map((r, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#53FC18]" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* Campaign's Clipping Projects Table */}
          <section className="overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--card)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Clips &amp; Projects in This Campaign
                </h2>
                <p className="text-xs text-[var(--soft)]">
                  Every video clipped here automatically includes this campaign&apos;s watermark and overlays.
                </p>
              </div>
              <span className="rounded-full border border-[var(--line)] bg-[var(--bg)] px-2.5 py-1 text-xs tabular-nums text-zinc-300">
                {initialProjects.length} total
              </span>
            </div>

            {initialProjects.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-400">
                No videos clipped for this campaign yet — paste a video link or drop an MP4 above!
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[var(--line)] bg-white/[0.015] text-[11px] uppercase tracking-wider text-zinc-400">
                    <tr>
                      <th className="px-5 py-3">Project</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Duration</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {initialProjects.map((p) => {
                      const isDone = p.status === "COMPLETED";
                      const isFailed = p.status === "FAILED";
                      return (
                        <tr key={p.id} className="group hover:bg-white/[0.02]">
                          <td className="px-5 py-3.5">
                            <Link
                              href={`/dashboard/projects/${p.id}`}
                              className="font-medium text-white group-hover:text-[#53FC18]"
                            >
                              {p.title}
                            </Link>
                            <div className="mt-0.5 text-[11px] text-zinc-500">
                              {new Date(p.createdAt).toLocaleString()}
                            </div>
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="rounded-md border border-[var(--line)] bg-[var(--bg)] px-2 py-0.5 text-[10.5px] font-semibold uppercase text-zinc-300">
                              {p.sourceType.replace("_", " ")}
                            </span>
                          </td>
                          <td className="px-4 py-3.5">
                            <div className="flex items-center gap-1.5 text-xs">
                              {isDone ? (
                                <CheckCircle2 className="h-4 w-4 text-[#53FC18]" />
                              ) : isFailed ? (
                                <AlertCircle className="h-4 w-4 text-rose-400" />
                              ) : (
                                <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
                              )}
                              <span className={isFailed ? "text-rose-300" : "text-zinc-200"}>
                                {isDone ? `${p.clipCount} clips ready` : p.stageMessage || p.status}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs tabular-nums text-zinc-400">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" />
                              {p.durationSeconds ? `${p.durationSeconds}s` : `${p.progress}%`}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              {!isDone && !isFailed && <StopProjectButton projectId={p.id} />}
                              <Link
                                href={`/dashboard/projects/${p.id}`}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-[#53FC18]/50 hover:text-[#53FC18]"
                              >
                                View
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </Link>
                              <DeleteProjectButton projectId={p.id} projectTitle={p.title} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: FULL CAMPAIGN SETTINGS */}
      {tab === "settings" && (
        <div className="grid gap-6 rounded-[18px] border border-[var(--line)] bg-[var(--card)] p-5 xl:grid-cols-[280px_1fr]">
          {/* Left: Watermark / Logo & Placement Settings */}
          <div className="flex flex-col gap-3">
            <div
              className="relative aspect-square overflow-hidden rounded-xl border border-[var(--line)]"
              style={{
                backgroundImage:
                  "linear-gradient(45deg, #141418 25%, #1c1c22 25%, #1c1c22 50%, #141418 50%, #141418 75%, #1c1c22 75%, #1c1c22)",
                backgroundSize: "20px 20px",
              }}
            >
              {isDrafting || uploading ? (
                <div className="flex h-full flex-col items-center justify-center bg-black/75 p-4 text-center text-xs text-zinc-300">
                  <Loader2 className="mb-2 h-6 w-6 animate-spin text-[#53FC18]" />
                  {uploading ? "Uploading brand watermark…" : "Working on Modal GPU…"}
                </div>
              ) : campaign.generatedImageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={campaign.generatedImageUrl}
                  alt={campaign.name}
                  className="h-full w-full object-contain p-4"
                  style={{ opacity: plan.imageOpacity ?? 0.85 }}
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center bg-black/70 p-4 text-center text-xs text-zinc-400">
                  <ImageIcon className="mb-2 h-6 w-6 text-zinc-500" />
                  <span>Upload the brand&apos;s transparent PNG logo below, or generate one with AI.</span>
                </div>
              )}
              <span className="absolute left-2 top-2 rounded bg-zinc-950/90 px-2 py-0.5 text-[10px] font-bold uppercase text-[#53FC18]">
                {(plan.imagePlacement || "bottom_right_watermark").replace(/_/g, " ")}
              </span>
            </div>

            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#53FC18]/45 bg-[#53FC18]/10 py-2 text-xs font-semibold text-[#53FC18] transition hover:bg-[#53FC18]/20">
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Brand Logo / PNG</span>
              <input
                type="file"
                accept="image/png,image/webp,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadWatermark(file);
                  e.target.value = "";
                }}
              />
            </label>

            <button
              type="button"
              disabled={saving || isDrafting}
              onClick={() => handleSave({ regenerateImage: true })}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500/50 hover:text-violet-300 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isDrafting ? "animate-spin" : ""}`} />
              Generate Graphic with AI
            </button>

            <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
              {(() => {
                const placement = plan.imagePlacement || "bottom_right_watermark";
                const axis = getWatermarkAxisMeta(placement);
                const defOff = getDefaultWatermarkOffsets(placement);
                const curX = plan.imageOffsetX ?? defOff.x;
                const curY = plan.imageOffsetY ?? defOff.y;
                return (
                  <>
                    <label className="grid gap-1 text-[11px] font-medium text-zinc-400">
                      Watermark / Graphic Placement
                      <select
                        value={placement}
                        onChange={(e) => {
                          const next = e.target.value as CampaignDraftPlan["imagePlacement"];
                          const nextDef = getDefaultWatermarkOffsets(next);
                          patchPlan({
                            imagePlacement: next,
                            imageOffsetX: nextDef.x,
                            imageOffsetY: nextDef.y,
                          });
                        }}
                        className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 text-xs text-white outline-none focus:border-[#53FC18]"
                      >
                        <option value="bottom_right_watermark">Bottom-Right Watermark (Organic)</option>
                        <option value="top_right_watermark">Top-Right Watermark (Organic)</option>
                        <option value="top_left_watermark">Top-Left Watermark (Organic)</option>
                        <option value="bottom_left_watermark">Bottom-Left Watermark (Organic)</option>
                        <option value="top_center">Top Center</option>
                        <option value="bottom_center">Bottom Center</option>
                        <option value="center">Center</option>
                        <option value="top_banner">Top Banner</option>
                        <option value="bottom_card">Bottom Promo Card</option>
                        <option value="end_card">Closing End Card</option>
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 text-[10.5px] text-zinc-400">
                        <span>{axis.xLabel}</span>
                        <input
                          type="number"
                          min={axis.xMin}
                          max={axis.xMax}
                          value={curX}
                          onChange={(e) =>
                            patchPlan({
                              imageOffsetX: Math.max(
                                axis.xMin,
                                Math.min(axis.xMax, Math.round(Number(e.target.value) || 0))
                              ),
                            })
                          }
                          className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 font-mono text-xs text-white outline-none focus:border-[#53FC18]"
                        />
                      </label>
                      <label className="grid gap-1 text-[10.5px] text-zinc-400">
                        <span>{axis.yLabel}</span>
                        <input
                          type="number"
                          min={axis.yMin}
                          max={axis.yMax}
                          value={curY}
                          onChange={(e) =>
                            patchPlan({
                              imageOffsetY: Math.max(
                                axis.yMin,
                                Math.min(axis.yMax, Math.round(Number(e.target.value) || 0))
                              ),
                            })
                          }
                          className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 font-mono text-xs text-white outline-none focus:border-[#53FC18]"
                        />
                      </label>
                    </div>
                  </>
                );
              })()}

              <div className="grid grid-cols-2 gap-2">
                <label className="grid gap-1 text-[10.5px] text-zinc-400">
                  Opacity: {Math.round((plan.imageOpacity ?? 0.85) * 100)}%
                  <input
                    type="range"
                    min={20}
                    max={100}
                    value={Math.round((plan.imageOpacity ?? 0.85) * 100)}
                    onChange={(e) => patchPlan({ imageOpacity: Number(e.target.value) / 100 })}
                    className="accent-[#53FC18]"
                  />
                </label>
                <label className="grid gap-1 text-[10.5px] text-zinc-400">
                  Size: {Math.round(plan.imageScalePct ?? 42)}%
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={Math.round(plan.imageScalePct ?? 42)}
                    onChange={(e) => patchPlan({ imageScalePct: Number(e.target.value) })}
                    className="accent-[#53FC18]"
                  />
                </label>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={(plan.imageDurationSec ?? 0) === 0}
                  onChange={(e) => patchPlan({ imageDurationSec: e.target.checked ? 0 : 5 })}
                  className="h-3.5 w-3.5 accent-[#53FC18]"
                />
                Keep watermark visible for full clip
              </label>
            </div>
          </div>

          {/* Right: Campaign Details, DeepSeek Draft, Captions, Overlays & Rules */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={campaign.name}
                onChange={(e) => setCampaign((prev) => ({ ...prev, name: e.target.value }))}
                className="h-10 min-w-[240px] flex-1 rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 font-display text-base font-semibold text-white outline-none focus:border-[#53FC18]"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={saving || isDrafting}
                  onClick={() => handleSave({ redraftWithDeepSeek: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-200 hover:bg-violet-500/20 disabled:opacity-50"
                >
                  <Brain className="h-3.5 w-3.5" />
                  <span>DeepSeek Draft</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#53FC18] px-3.5 py-2 text-xs font-bold text-zinc-950 hover:brightness-110 disabled:opacity-50"
                >
                  {savedNotice ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Saved
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" /> Save Settings
                    </>
                  )}
                </button>

                {confirmDelete ? (
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={handleDeleteCampaign}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      {deleting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                      <span>Confirm Delete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-lg border border-zinc-700 px-2.5 py-2 text-xs text-zinc-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={handleDeleteCampaign}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>

            {/* Platform Copy */}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#53FC18]">
                    TikTok / Reels Caption
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("cap", plan.captionTemplate || "")}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-[#53FC18]"
                  >
                    {copiedKey === "cap" ? <Check className="h-3 w-3 text-[#53FC18]" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={plan.captionTemplate || ""}
                  onChange={(e) => patchPlan({ captionTemplate: e.target.value })}
                  className="w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] p-2 text-xs text-zinc-200 outline-none focus:border-[#53FC18]"
                />
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                    YouTube Shorts Title
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("yt", plan.youtubeTitleTemplate || "")}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-[#53FC18]"
                  >
                    {copiedKey === "yt" ? <Check className="h-3 w-3 text-[#53FC18]" /> : <Copy className="h-3 w-3" />}
                    Copy
                  </button>
                </div>
                <input
                  type="text"
                  value={plan.youtubeTitleTemplate || ""}
                  onChange={(e) => patchPlan({ youtubeTitleTemplate: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-zinc-200 outline-none focus:border-[#53FC18]"
                />
              </div>
            </div>

            {/* On-Screen Overlays & Custom Timed Callouts */}
            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 space-y-3">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                On-Screen Video Overlays
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(plan.enableHookOverlay)}
                      onChange={(e) => patchPlan({ enableHookOverlay: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#53FC18]"
                    />
                    Opening Hook (0–3.5s)
                  </label>
                  <input
                    type="text"
                    disabled={!plan.enableHookOverlay}
                    value={plan.hookText || ""}
                    onChange={(e) => patchPlan({ hookText: e.target.value })}
                    placeholder="Off"
                    className="h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(plan.enableBadgeOverlay)}
                      onChange={(e) => patchPlan({ enableBadgeOverlay: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#53FC18]"
                    />
                    Corner Text Badge
                  </label>
                  <input
                    type="text"
                    disabled={!plan.enableBadgeOverlay}
                    value={plan.badgeText || ""}
                    onChange={(e) => patchPlan({ badgeText: e.target.value })}
                    placeholder="Off"
                    className="h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white disabled:opacity-40"
                  />
                </div>

                <div className="space-y-1">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(plan.enableCtaOverlay)}
                      onChange={(e) => patchPlan({ enableCtaOverlay: e.target.checked })}
                      className="h-3.5 w-3.5 accent-[#53FC18]"
                    />
                    Closing CTA (last 4.5s)
                  </label>
                  <input
                    type="text"
                    disabled={!plan.enableCtaOverlay}
                    value={plan.ctaText || ""}
                    onChange={(e) => patchPlan({ ctaText: e.target.value })}
                    placeholder="Off"
                    className="h-8 w-full rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white disabled:opacity-40"
                  />
                </div>
              </div>

              <div className="border-t border-white/[0.06] pt-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Custom Timed On-Screen Callouts ({(plan.textOverlays || []).length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      patchPlan({
                        textOverlays: [
                          ...(plan.textOverlays || []),
                          { kind: "callout", text: "", position: "top", startSec: 2, durationSec: 4 },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-[#53FC18]/35 bg-[#53FC18]/10 px-2 py-1 text-[10.5px] font-semibold text-[#53FC18]"
                  >
                    <Plus className="h-3 w-3" /> Add Overlay
                  </button>
                </div>

                {(plan.textOverlays || []).map((ov, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-[1fr_92px_72px_72px_32px]">
                    <input
                      type="text"
                      value={ov.text}
                      onChange={(e) => {
                        const next = [...(plan.textOverlays || [])];
                        next[idx] = { ...ov, text: e.target.value };
                        patchPlan({ textOverlays: next });
                      }}
                      placeholder="On-screen text…"
                      className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2.5 text-xs text-white"
                    />
                    <select
                      value={ov.position}
                      onChange={(e) => {
                        const next = [...(plan.textOverlays || [])];
                        next[idx] = { ...ov, position: e.target.value as "top" | "center" | "bottom" };
                        patchPlan({ textOverlays: next });
                      }}
                      className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 text-xs text-white"
                    >
                      <option value="top">Top</option>
                      <option value="center">Center</option>
                      <option value="bottom">Bottom</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={ov.startSec}
                      onChange={(e) => {
                        const next = [...(plan.textOverlays || [])];
                        next[idx] = { ...ov, startSec: Number(e.target.value) || 0 };
                        patchPlan({ textOverlays: next });
                      }}
                      title="Start second"
                      className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={ov.durationSec}
                      onChange={(e) => {
                        const next = [...(plan.textOverlays || [])];
                        next[idx] = { ...ov, durationSec: Number(e.target.value) || 0 };
                        patchPlan({ textOverlays: next });
                      }}
                      title="Duration seconds (0 = until end)"
                      className="h-8 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-2 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patchPlan({
                          textOverlays: (plan.textOverlays || []).filter((_, i) => i !== idx),
                        })
                      }
                      className="grid h-8 w-8 place-items-center rounded-lg border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* DeepSeek Categorized Rules */}
            {plan.customRules && plan.customRules.length > 0 && (
              <div className="rounded-xl border border-violet-500/20 bg-violet-500/[0.04] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-300">
                  Extracted Campaign Rules ({plan.customRules.length})
                </div>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {plan.customRules.map((cr, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-2 rounded-lg border border-white/[0.05] bg-black/30 px-2.5 py-1.5 text-xs"
                    >
                      <span
                        className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold uppercase ${
                          cr.severity === "avoid"
                            ? "bg-rose-500/20 text-rose-300"
                            : cr.severity === "tip"
                              ? "bg-sky-500/20 text-sky-300"
                              : "bg-[#53FC18]/15 text-[#53FC18]"
                        }`}
                      >
                        {cr.category}
                      </span>
                      <span className="text-zinc-200">{cr.rule}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* DO & DON'T Lists */}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-[#53FC18]/20 bg-[#53FC18]/[0.03] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#53FC18]">
                  DO — Required ({doRules.length})
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-zinc-200">
                  {doRules.slice(0, 8).map((r, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#53FC18]" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.03] p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                  DON&apos;T — Avoid ({dontRules.length})
                </div>
                <ul className="mt-2 space-y-1.5 text-xs text-zinc-300">
                  {dontRules.slice(0, 8).map((r, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                      <span>{r}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Editable Raw Brief */}
            <label className="grid gap-1 text-[11px] font-medium text-zinc-400">
              Original Pasted Brief (edit &amp; click &ldquo;DeepSeek Draft&rdquo; to re-analyze)
              <textarea
                rows={4}
                value={campaign.requirementsText}
                onChange={(e) =>
                  setCampaign((prev) => ({ ...prev, requirementsText: e.target.value }))
                }
                className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3 text-xs text-zinc-300 outline-none focus:border-[#53FC18]"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
