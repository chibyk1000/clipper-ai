import type { CampaignDraftPlan } from "@clipper/shared";

export function normalizeDraftPlan(
  raw: Partial<CampaignDraftPlan> | null | undefined,
  fallbackName: string
): CampaignDraftPlan {
  const r = raw ?? {};
  return {
    summary: r.summary ?? "",
    brandName: r.brandName ?? fallbackName,
    contentFilter: r.contentFilter ?? "",
    requiredMentions: r.requiredMentions ?? [],
    hookText: r.hookText ?? "",
    badgeText: r.badgeText ?? "",
    ctaText: r.ctaText ?? "",
    enableHookOverlay: r.enableHookOverlay ?? false,
    enableBadgeOverlay: r.enableBadgeOverlay ?? false,
    enableCtaOverlay: r.enableCtaOverlay ?? false,
    enableImageOverlay: r.enableImageOverlay ?? true,
    captionTemplate: r.captionTemplate ?? "",
    youtubeTitleTemplate: r.youtubeTitleTemplate ?? "",
    hashtags: r.hashtags ?? [],
    doRules: r.doRules ?? [],
    dontRules: r.dontRules ?? [],
    customRules: r.customRules ?? [],
    checklist: r.checklist ?? [],
    referenceLinks: r.referenceLinks ?? [],
    recommendedMinSeconds: r.recommendedMinSeconds,
    recommendedMaxSeconds: r.recommendedMaxSeconds,
    recommendedLayoutMode: r.recommendedLayoutMode,
    recommendedMemeIntensity: r.recommendedMemeIntensity,
    imagePrompt: r.imagePrompt ?? "",
    imagePlacement: r.imagePlacement ?? "bottom_right_watermark",
    imageOpacity: r.imageOpacity ?? 0.9,
    imageScalePct: r.imageScalePct ?? 42,
    imageStartPct: r.imageStartPct ?? 0,
    imageDurationSec: r.imageDurationSec ?? 0,
    textOverlays: r.textOverlays ?? [],
  };
}
