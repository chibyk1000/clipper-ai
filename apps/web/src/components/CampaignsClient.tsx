"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Megaphone,
  Sparkles,
  Loader2,
  Trash2,
  Settings,
  ArrowUpRight,
  Plus,
  X,
  FolderKanban,
  Image as ImageIcon,
} from "lucide-react";
import type { CampaignDraftPlan } from "@clipper/shared";

export interface CampaignItem {
  id: string;
  name: string;
  requirementsText: string;
  status: string;
  aiModelUsed: string | null;
  imageModelId: string;
  draftPlan: CampaignDraftPlan;
  generatedImageUrl: string | null;
  generatedThumbUrl: string | null;
  errorMessage: string | null;
  projectCount?: number;
  createdAt: string;
}

const EXAMPLE_BRIEF = `Caylus GTA 6 Clipping Brief
Content: [Caylus YouTube Channel](https://www.youtube.com/channel/UCVAYy7_zddIx6USjXscV9Vg) (REAL GTA 6 CONTENT ONLY)
Promote Good Kernel through Caylus GTA Clips. PLACE THE WATERMARKS ORGANICALLY SO IT LOOKS LIKE PART OF THE CLIP!
DO
MUST TAG @goodkernelsnacks first line of description/caption
YouTube clippers: MUST TAG @goodkernelsnacks in the video TITLE, not the description
MUST add #GoodKernelPartner as first hashtag
MUST ADD AT LEAST ONE ON SCREEN WATERMARK
DON'T
DO NOT drive negativity toward the brand or creator
DO NOT create clickbait captions or mislead viewers
DO NOT upload the same moment more than once`;

export function CampaignsClient({ initialCampaigns }: { initialCampaigns: CampaignItem[] }) {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignItem[]>(initialCampaigns);
  const [showCreate, setShowCreate] = useState(initialCampaigns.length === 0);
  const [name, setName] = useState("");
  const [requirementsText, setRequirementsText] = useState("");
  const [imageModelId, setImageModelId] = useState<"flux-schnell" | "nano-banana-2" | "nano-banana-pro">(
    "flux-schnell"
  );
  const [generateImage, setGenerateImage] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const hasDrafting = campaigns.some((c) => c.status === "drafting");

  useEffect(() => {
    if (!hasDrafting) return;
    const timer = setInterval(async () => {
      const res = await fetch("/api/campaigns", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setCampaigns((prev) =>
          (data.campaigns as CampaignItem[]).map((fresh) => ({
            ...fresh,
            projectCount: prev.find((p) => p.id === fresh.id)?.projectCount ?? 0,
          }))
        );
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [hasDrafting]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!requirementsText.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim() || undefined,
          requirementsText: requirementsText.trim(),
          imageModelId,
          generateImage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to draft campaign.");
        return;
      }
      setCampaigns((prev) => [{ ...data.campaign, projectCount: 0 }, ...prev]);
      setName("");
      setRequirementsText("");
      setShowCreate(false);
      router.refresh();
    } catch {
      setError("Network error while drafting campaign.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(c: CampaignItem) {
    if (confirmDeleteId !== c.id) {
      setConfirmDeleteId(c.id);
      return;
    }
    setDeletingId(c.id);
    setError(null);
    try {
      const res = await fetch(`/api/campaigns/${c.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Failed to delete campaign.");
        return;
      }
      setCampaigns((prev) => prev.filter((item) => item.id !== c.id));
      setConfirmDeleteId(null);
      router.refresh();
    } catch {
      setError("Network error while deleting campaign.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Campaigns
          </h1>
          <p className="mt-0.5 text-sm text-[var(--soft)]">
            Click any campaign to paste video links or upload footage for clips. Edit logos, overlays &amp; rules in each campaign&apos;s Settings.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className={showCreate ? "cm-pill h-10 px-4 text-xs" : "cm-go h-10 px-4 text-xs font-bold"}
        >
          {showCreate ? (
            <>
              <X className="h-3.5 w-3.5" /> Close Form
            </>
          ) : (
            <>
              <Plus className="h-4 w-4" /> New Campaign
            </>
          )}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Collapsible New Campaign Form */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-[18px] border border-[#53FC18]/30 bg-[var(--card)] p-5 space-y-4 shadow-xl"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#53FC18]/15 text-[#53FC18]">
                <Megaphone className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Create Campaign from Requirements
                </h2>
                <p className="text-xs text-[var(--soft)]">
                  Paste any brand brief — open-source DeepSeek drafts the rules, captions, and overlay settings, then saves it to your list.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {requirementsText && (
                <button
                  type="button"
                  onClick={() => setRequirementsText("")}
                  className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-zinc-400 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setRequirementsText(EXAMPLE_BRIEF)}
                className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#53FC18]/50 hover:text-[#53FC18]"
              >
                Load sample brief
              </button>
            </div>
          </div>

          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Campaign Name (optional — auto-detected from brief)"
            className="h-10 w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] px-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
          />

          <textarea
            rows={6}
            required
            value={requirementsText}
            onChange={(e) => setRequirementsText(e.target.value)}
            placeholder="Paste campaign requirements, DO/DON'T rules, @mentions, #hashtags, and logo links..."
            className="w-full rounded-xl border border-[var(--line)] bg-[var(--bg)] p-3.5 text-sm text-white placeholder:text-zinc-500 outline-none focus:border-[#53FC18]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={generateImage}
                  onChange={(e) => setGenerateImage(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#53FC18]"
                />
                Auto-generate AI graphic (uncheck to upload the brand&apos;s official PNG logo in Settings)
              </label>

              {generateImage && (
                <select
                  value={imageModelId}
                  onChange={(e) =>
                    setImageModelId(
                      e.target.value as "flux-schnell" | "nano-banana-2" | "nano-banana-pro"
                    )
                  }
                  className="h-9 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 text-xs font-medium text-white outline-none focus:border-[#53FC18]"
                >
                  <option value="flux-schnell">Image: FLUX.1 [schnell] (Open Source)</option>
                  <option value="nano-banana-2">Image: Nano Banana 2 (Runware · 2K)</option>
                  <option value="nano-banana-pro">Image: Nano Banana Pro (Runware · 2K)</option>
                </select>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="cm-go h-10 px-5 text-xs font-bold disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Saving &amp; Drafting…
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" /> Save Campaign
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Clean Saved Campaigns List */}
      <section className="overflow-hidden rounded-[18px] border border-[var(--line)] bg-[var(--card)]">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
          <span className="font-display text-sm font-semibold text-white">
            Saved Campaigns ({campaigns.length})
          </span>
          <span className="text-xs text-zinc-500">Click a campaign to clip videos for it</span>
        </div>

        {campaigns.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-medium text-zinc-300">No campaigns saved yet</p>
            <p className="mt-1 text-xs text-[var(--soft)]">
              Click &ldquo;New Campaign&rdquo; above and paste your first campaign brief.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {campaigns.map((c) => {
              const plan = c.draftPlan;
              const isDrafting = c.status === "drafting";
              return (
                <div
                  key={c.id}
                  className="group flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-white/[0.02]"
                >
                  {/* Clickable Main Campaign Info -> Opens Clipping Workspace */}
                  <Link
                    href={`/dashboard/campaigns/${c.id}`}
                    className="flex min-w-0 flex-1 items-center gap-4"
                  >
                    <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-[var(--line)] bg-zinc-950">
                      {c.generatedImageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.generatedImageUrl}
                          alt={c.name}
                          className="h-full w-full object-contain p-1"
                        />
                      ) : (
                        <ImageIcon className="h-5 w-5 text-zinc-600" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-display text-base font-semibold text-white group-hover:text-[#53FC18]">
                          {c.name}
                        </span>
                        <span className="rounded-full bg-[#53FC18]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[#53FC18]">
                          {plan.brandName}
                        </span>
                        {isDrafting ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10.5px] font-medium text-violet-300">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            DeepSeek drafting…
                          </span>
                        ) : (
                          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                            {c.aiModelUsed || "Ready"}
                          </span>
                        )}
                      </div>

                      <p className="mt-0.5 truncate text-xs text-zinc-400">
                        {plan.summary || "Click to upload videos or paste links for this campaign."}
                      </p>

                      <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                        <span className="inline-flex items-center gap-1 text-zinc-400">
                          <FolderKanban className="h-3 w-3" />
                          {c.projectCount ?? 0} project{(c.projectCount ?? 0) === 1 ? "" : "s"}
                        </span>
                        {(plan.requiredMentions || []).slice(0, 2).map((m) => (
                          <span key={m} className="text-[#53FC18]/80">
                            {m}
                          </span>
                        ))}
                        {(plan.hashtags || []).slice(0, 2).map((tag) => (
                          <span key={tag} className="text-violet-300/80">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </Link>

                  {/* Right Row Actions */}
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/dashboard/campaigns/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#53FC18] px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:brightness-110"
                    >
                      <span>Open</span>
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>

                    <Link
                      href={`/dashboard/campaigns/${c.id}?tab=settings`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg)] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white"
                      title="Edit campaign rules, logo & overlays"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Settings</span>
                    </Link>

                    {confirmDeleteId === c.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === c.id}
                          onClick={() => handleDelete(c)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {deletingId === c.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                          <span>Confirm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg border border-zinc-700 px-2 py-1.5 text-xs text-zinc-400 hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDelete(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                        title="Delete campaign"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
