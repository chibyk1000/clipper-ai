export interface PricingTier {
  id: "free" | "creator" | "streamer_pro" | "agency";
  name: string;
  monthlyPriceUsd: number;
  annualMonthlyPriceUsd: number;
  monthlyMinutes: number;
  maxResolution: "720p" | "1080p" | "4K";
  watermark: boolean;
  liveChannels: number;
  brandKits: number;
  seats: number;
  retentionDays: number;
  memePacks: string;
  highlights: string[];
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: "free",
    name: "Free",
    monthlyPriceUsd: 0,
    annualMonthlyPriceUsd: 0,
    monthlyMinutes: 60,
    maxResolution: "720p",
    watermark: true,
    liveChannels: 0,
    brandKits: 0,
    seats: 1,
    retentionDays: 7,
    memePacks: "Starter Meme Pack",
    highlights: [
      "60 source mins / month",
      "720p vertical exports (watermarked)",
      "AI High-Catching Moment detection",
      "Starter AI Meme Director",
    ],
  },
  {
    id: "creator",
    name: "Creator",
    monthlyPriceUsd: 19,
    annualMonthlyPriceUsd: 12,
    monthlyMinutes: 250,
    maxResolution: "1080p",
    watermark: false,
    liveChannels: 0,
    brandKits: 1,
    seats: 1,
    retentionDays: 30,
    memePacks: "Full Library + Custom Uploads",
    highlights: [
      "250 source mins / month",
      "1080p clean exports (no watermark)",
      "Kick, Twitch, YouTube & Rumble VODs",
      "Facecam + Gameplay auto-split",
      "Custom meme pack uploads",
    ],
  },
  {
    id: "streamer_pro",
    name: "Streamer Pro",
    monthlyPriceUsd: 39,
    annualMonthlyPriceUsd: 24,
    monthlyMinutes: 750,
    maxResolution: "4K",
    watermark: false,
    liveChannels: 1,
    brandKits: 3,
    seats: 2,
    retentionDays: 90,
    memePacks: "Full Library + Custom + Priority",
    highlights: [
      "750 source mins / month",
      "1 Real-Time Live Stream Auto-Clipper (Kick / Twitch / YT)",
      "4K exports & priority GPU queue",
      "Discord live clip webhook alerts",
      "Saved Facecam presets per channel",
    ],
  },
  {
    id: "agency",
    name: "Clipping Agency",
    monthlyPriceUsd: 99,
    annualMonthlyPriceUsd: 69,
    monthlyMinutes: 2500,
    maxResolution: "4K",
    watermark: false,
    liveChannels: 5,
    brandKits: 10,
    seats: 5,
    retentionDays: 365,
    memePacks: "Shared Agency Packs + API",
    highlights: [
      "2,500 source mins / month + rollover",
      "5 simultaneous Live Stream watchers",
      "5 team seats & 10 Brand Kits",
      "REST API & webhook automations",
      "Top-up packs ($10 / 150 extra mins)",
    ],
  },
];

export const TOPUP_PACK_MINUTES = 150;
export const TOPUP_PACK_PRICE_USD = 10;

export function getTierById(tierId: string): PricingTier {
  return PRICING_TIERS.find((t) => t.id === tierId) ?? PRICING_TIERS[0];
}

export function getPlanMonthlyGrantSeconds(tierId: string): number {
  return getTierById(tierId).monthlyMinutes * 60;
}

export function estimateReservationSeconds(durationSeconds?: number): number {
  if (!durationSeconds || durationSeconds <= 0) {
    return 180; // Default 3-minute reservation before ffprobe settles exact length
  }
  return Math.max(30, Math.ceil(durationSeconds));
}

export function formatSecondsAsMinutes(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.abs(Math.floor(seconds % 60));
  if (mins === 0) return `${secs}s`;
  return secs === 0 ? `${mins}m` : `${mins}m ${secs}s`;
}
