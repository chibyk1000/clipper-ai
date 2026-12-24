import type { CSSProperties } from "react";
import type { CampaignDraftPlan, CampaignOverlayPlacement } from "@clipper/shared";

export function getDefaultWatermarkOffsets(placement: CampaignOverlayPlacement): {
  x: number;
  y: number;
} {
  switch (placement) {
    case "top_left_watermark":
    case "top_right_watermark":
    case "top_right_badge":
      return { x: 36, y: 96 };
    case "top_center":
      return { x: 0, y: 96 };
    case "top_banner":
      return { x: 0, y: 110 };
    case "bottom_left_watermark":
    case "bottom_right_watermark":
    case "bottom_card":
      return { x: 36, y: 260 };
    case "bottom_center":
    case "end_card":
      return { x: 0, y: 260 };
    case "center":
      return { x: 0, y: 0 };
    default:
      return { x: 36, y: 260 };
  }
}

export function getWatermarkAxisMeta(placement: CampaignOverlayPlacement): {
  xLabel: string;
  yLabel: string;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  hAnchor: "left" | "right" | "center";
  vAnchor: "top" | "bottom" | "center";
} {
  switch (placement) {
    case "top_left_watermark":
      return {
        xLabel: "From Left (px)",
        yLabel: "From Top (px)",
        xMin: 0,
        xMax: 700,
        yMin: 0,
        yMax: 1500,
        hAnchor: "left",
        vAnchor: "top",
      };
    case "top_right_watermark":
    case "top_right_badge":
      return {
        xLabel: "From Right (px)",
        yLabel: "From Top (px)",
        xMin: 0,
        xMax: 700,
        yMin: 0,
        yMax: 1500,
        hAnchor: "right",
        vAnchor: "top",
      };
    case "top_center":
    case "top_banner":
      return {
        xLabel: "Horizontal Nudge (px)",
        yLabel: "From Top (px)",
        xMin: -400,
        xMax: 400,
        yMin: 0,
        yMax: 1500,
        hAnchor: "center",
        vAnchor: "top",
      };
    case "bottom_left_watermark":
      return {
        xLabel: "From Left (px)",
        yLabel: "From Bottom (px)",
        xMin: 0,
        xMax: 700,
        yMin: 0,
        yMax: 1500,
        hAnchor: "left",
        vAnchor: "bottom",
      };
    case "bottom_center":
    case "end_card":
      return {
        xLabel: "Horizontal Nudge (px)",
        yLabel: "From Bottom (px)",
        xMin: -400,
        xMax: 400,
        yMin: 0,
        yMax: 1500,
        hAnchor: "center",
        vAnchor: "bottom",
      };
    case "center":
      return {
        xLabel: "Horizontal Nudge (px)",
        yLabel: "Vertical Nudge (px)",
        xMin: -400,
        xMax: 400,
        yMin: -750,
        yMax: 750,
        hAnchor: "center",
        vAnchor: "center",
      };
    case "bottom_right_watermark":
    case "bottom_card":
    default:
      return {
        xLabel: "From Right (px)",
        yLabel: "From Bottom (px)",
        xMin: 0,
        xMax: 700,
        yMin: 0,
        yMax: 1500,
        hAnchor: "right",
        vAnchor: "bottom",
      };
  }
}

export function getWatermarkPreviewStyle(
  placement: CampaignOverlayPlacement,
  scalePct: number,
  opacity: number,
  offsetX?: number,
  offsetY?: number
): CSSProperties {
  const def = getDefaultWatermarkOffsets(placement);
  const axis = getWatermarkAxisMeta(placement);
  const ox = offsetX ?? def.x;
  const oy = offsetY ?? def.y;

  const style: CSSProperties = {
    width: `${Math.max(10, Math.min(96.3, scalePct))}%`,
    opacity,
  };

  const transforms: string[] = [];

  if (axis.hAnchor === "left") {
    style.left = `${(ox / 1080) * 100}%`;
  } else if (axis.hAnchor === "right") {
    style.right = `${(ox / 1080) * 100}%`;
  } else {
    style.left = `${50 + (ox / 1080) * 100}%`;
    transforms.push("translateX(-50%)");
  }

  if (axis.vAnchor === "top") {
    style.top = `${(oy / 1920) * 100}%`;
  } else if (axis.vAnchor === "bottom") {
    style.bottom = `${(oy / 1920) * 100}%`;
  } else {
    style.top = `${50 + (oy / 1920) * 100}%`;
    transforms.push("translateY(-50%)");
  }

  if (transforms.length > 0) {
    style.transform = transforms.join(" ");
  }

  return style;
}

export function normalizeDraftPlan(
  raw: Partial<CampaignDraftPlan> | null | undefined,
  fallbackName: string
): CampaignDraftPlan {
  const r = raw ?? {};
  const placement = r.imagePlacement ?? "bottom_right_watermark";
  const defaults = getDefaultWatermarkOffsets(placement);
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
    imagePlacement: placement,
    imageOpacity: r.imageOpacity ?? 0.9,
    imageScalePct: r.imageScalePct ?? 42,
    imageOffsetX: r.imageOffsetX ?? defaults.x,
    imageOffsetY: r.imageOffsetY ?? defaults.y,
    imageStartPct: r.imageStartPct ?? 0,
    imageDurationSec: r.imageDurationSec ?? 0,
    textOverlays: r.textOverlays ?? [],
  };
}
