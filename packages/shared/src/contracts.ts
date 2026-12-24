import { z } from "zod";

export const PIPELINE_STAGES = [
  { key: "QUEUED", label: "Queued", progress: 5 },
  { key: "PROBING", label: "Probing Stream / Video", progress: 12 },
  { key: "EXTRACT_SIGNALS", label: "Extracting Audio & Visual Signals", progress: 24 },
  { key: "TRANSCRIBING", label: "AI Transcription & Audio Hype", progress: 40 },
  { key: "FIND_CATCHING", label: "Scoring High-Catching Moments", progress: 56 },
  { key: "FETCH_SEGMENTS", label: "Fetching High-Res Segments", progress: 66 },
  { key: "MEME_DIRECTING", label: "AI Meme Director & Beat Matching", progress: 76 },
  { key: "REFRAMING", label: "YOLO / Facecam & Active Speaker Reframe", progress: 86 },
  { key: "RENDERING", label: "Compositing Memes, Captions & Rendering", progress: 94 },
  { key: "COMPLETED", label: "Completed", progress: 100 },
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number]["key"] | "FAILED";

export const LayoutModeSchema = z.enum([
  "auto",
  "facecam_gameplay",
  "single_track",
  "split_duo",
  "fill_blur",
]);
export type LayoutMode = z.infer<typeof LayoutModeSchema>;

export const MemeIntensitySchema = z.enum(["off", "subtle", "viral"]);
export type MemeIntensity = z.infer<typeof MemeIntensitySchema>;

export const MemeInsertModeSchema = z.enum([
  "cutaway_full",
  "greenscreen_chroma",
  "pip_overlay",
]);
export type MemeInsertMode = z.infer<typeof MemeInsertModeSchema>;

export const MemeCategorySchema = z.enum([
  "shock",
  "fail",
  "roast",
  "awkward",
  "hype",
  "cap",
]);
export type MemeCategory = z.infer<typeof MemeCategorySchema>;

export const CaptionPresetIdSchema = z.enum([
  "hormozi_pop",
  "streamer_neon",
  "highlight_box",
  "minimal_clean",
]);
export type CaptionPresetId = z.infer<typeof CaptionPresetIdSchema>;

export interface CaptionPresetConfig {
  id: CaptionPresetId;
  name: string;
  description: string;
  fontName: string;
  fontSize: number;
  primaryColor: string;
  highlightColor: string;
  outlineColor: string;
  backgroundColor?: string;
  uppercase: boolean;
  wordsPerChunk: number;
  positionY: number; // % from top (0-100)
}

export const CAPTION_PRESETS: Record<CaptionPresetId, CaptionPresetConfig> = {
  hormozi_pop: {
    id: "hormozi_pop",
    name: "Hormozi Pop",
    description: "Bold yellow/green active word highlight with heavy black stroke",
    fontName: "Arial Black",
    fontSize: 74,
    primaryColor: "#FFFFFF",
    highlightColor: "#FACC15",
    outlineColor: "#000000",
    uppercase: true,
    wordsPerChunk: 3,
    positionY: 72,
  },
  streamer_neon: {
    id: "streamer_neon",
    name: "Kick / Streamer Neon",
    description: "High-energy emerald glow tuned for gaming & IRL clips",
    fontName: "Impact",
    fontSize: 72,
    primaryColor: "#FFFFFF",
    highlightColor: "#53FC18",
    outlineColor: "#09090B",
    uppercase: true,
    wordsPerChunk: 3,
    positionY: 66,
  },
  highlight_box: {
    id: "highlight_box",
    name: "Highlight Pill",
    description: "Clean white text with vibrant violet active pill background",
    fontName: "DejaVu Sans",
    fontSize: 64,
    primaryColor: "#FFFFFF",
    highlightColor: "#A855F7",
    outlineColor: "#000000",
    backgroundColor: "#18181B",
    uppercase: false,
    wordsPerChunk: 4,
    positionY: 75,
  },
  minimal_clean: {
    id: "minimal_clean",
    name: "Minimal Clean",
    description: "Subtle podcast style with crisp drop shadow",
    fontName: "DejaVu Sans",
    fontSize: 56,
    primaryColor: "#F4F4F5",
    highlightColor: "#38BDF8",
    outlineColor: "#09090B",
    uppercase: false,
    wordsPerChunk: 5,
    positionY: 78,
  },
};

export const NormalizedBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.05).max(1),
  h: z.number().min(0.05).max(1),
});
export type NormalizedBox = z.infer<typeof NormalizedBoxSchema>;

export const ProjectSettingsSchema = z
  .object({
    targetClipCount: z.number().int().min(1).max(15).default(3),
    minClipSeconds: z.number().int().min(10).max(180).default(15),
    maxClipSeconds: z.number().int().min(10).max(180).default(60),
    layoutMode: LayoutModeSchema.default("auto"),
    memeIntensity: MemeIntensitySchema.default("viral"),
    captionPreset: CaptionPresetIdSchema.default("streamer_neon"),
    topicPrompt: z.string().max(300).optional(),
    facecamBox: NormalizedBoxSchema.optional(),
    campaignId: z.string().uuid().optional().nullable(),
  })
  .refine((s) => s.maxClipSeconds >= s.minClipSeconds, {
    message: "Max clip length must be greater than or equal to min clip length (max 3 mins).",
    path: ["maxClipSeconds"],
  });
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const CreateProjectSchema = z.object({
  title: z.string().min(1).max(140).optional(),
  sourceUrl: z.string().url().optional(),
  uploadedR2Key: z.string().min(1).optional(),
  settings: ProjectSettingsSchema.default({}),
});

export const MemeInsertOverrideSchema = z.object({
  memeAssetId: z.string().uuid(),
  triggerMs: z.number().int().min(0),
  durationMs: z.number().int().min(400).max(6000),
  insertMode: MemeInsertModeSchema,
  audioMixMode: z.enum(["duck_original", "mute_original", "layer_sfx"]).default("duck_original"),
  positionBox: NormalizedBoxSchema.optional(),
  aiRationale: z.string().max(300).optional(),
});

export const EditedWordSchema = z.object({
  text: z.string().min(1).max(80),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(1),
  speaker: z.string().max(16).optional(),
});
export type EditedWord = z.infer<typeof EditedWordSchema>;

export const CampaignOverlayPlacementSchema = z.enum([
  "top_left_watermark",
  "top_right_watermark",
  "bottom_left_watermark",
  "bottom_right_watermark",
  "top_center",
  "bottom_center",
  "center",
  "top_banner",
  "bottom_card",
  "top_right_badge",
  "end_card",
]);
export type CampaignOverlayPlacement = z.infer<typeof CampaignOverlayPlacementSchema>;

export const CampaignTextOverlaySchema = z.object({
  kind: z.enum(["hook", "badge", "cta", "callout"]),
  text: z.string().min(1).max(140),
  position: z.enum(["top", "center", "bottom"]),
  startSec: z.number().min(0).max(180),
  durationSec: z.number().min(0).max(180),
});

export const CampaignCustomRuleSchema = z.object({
  category: z.string().max(50),
  rule: z.string().max(300),
  severity: z.enum(["required", "avoid", "tip"]).default("required"),
});
export type CampaignCustomRule = z.infer<typeof CampaignCustomRuleSchema>;

export const CampaignDraftPlanSchema = z.object({
  summary: z.string().max(600),
  brandName: z.string().max(80),
  contentFilter: z.string().max(240).optional().default(""),
  requiredMentions: z.array(z.string().max(60)).max(10).optional().default([]),
  hookText: z.string().max(140).default(""),
  badgeText: z.string().max(80).default(""),
  ctaText: z.string().max(140).default(""),
  enableHookOverlay: z.boolean().optional().default(false),
  enableBadgeOverlay: z.boolean().optional().default(false),
  enableCtaOverlay: z.boolean().optional().default(false),
  enableImageOverlay: z.boolean().optional().default(true),
  captionTemplate: z.string().max(800),
  youtubeTitleTemplate: z.string().max(140).optional().default(""),
  hashtags: z.array(z.string().max(50)).max(15),
  doRules: z.array(z.string().max(260)).max(16).optional().default([]),
  dontRules: z.array(z.string().max(260)).max(16).optional().default([]),
  customRules: z.array(CampaignCustomRuleSchema).max(20).optional().default([]),
  checklist: z.array(z.string().max(260)).max(15).default([]),
  referenceLinks: z
    .array(z.object({ label: z.string().max(80), url: z.string().max(500) }))
    .max(10)
    .optional()
    .default([]),
  recommendedMinSeconds: z.number().int().min(10).max(180).optional(),
  recommendedMaxSeconds: z.number().int().min(10).max(180).optional(),
  recommendedLayoutMode: LayoutModeSchema.optional(),
  recommendedMemeIntensity: MemeIntensitySchema.optional(),
  imagePrompt: z.string().max(600),
  imagePlacement: CampaignOverlayPlacementSchema,
  imageOpacity: z.number().min(0.2).max(1).optional().default(0.85),
  imageScalePct: z.number().min(10).max(100).optional().default(42),
  imageOffsetX: z.number().int().min(-540).max(900).optional(),
  imageOffsetY: z.number().int().min(-960).max(1600).optional(),
  imageStartPct: z.number().min(0).max(95),
  imageDurationSec: z.number().min(0).max(180),
  textOverlays: z.array(CampaignTextOverlaySchema).max(12).default([]),
});
export type CampaignDraftPlan = z.infer<typeof CampaignDraftPlanSchema>;

export const CreateCampaignSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  requirementsText: z.string().min(15, "Paste at least a few words of campaign requirements.").max(12000),
  imageModelId: z
    .enum(["flux-schnell", "nano-banana-pro", "nano-banana-2"])
    .default("flux-schnell"),
  generateImage: z.boolean().default(false),
});

export const UpdateCampaignSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  requirementsText: z.string().min(15).max(12000).optional(),
  draftPlan: CampaignDraftPlanSchema.optional(),
  regenerateImage: z.boolean().optional(),
  redraftWithDeepSeek: z.boolean().optional(),
  imageModelId: z
    .enum(["flux-schnell", "nano-banana-pro", "nano-banana-2"])
    .optional(),
});

export const ClipOverlayConfigSchema = z.object({
  enableImageOverlay: z.boolean().default(false),
  imageR2Key: z.string().nullable().optional(),
  imagePlacement: CampaignOverlayPlacementSchema.default("bottom_right_watermark"),
  imageOpacity: z.number().min(0.2).max(1).default(0.9),
  imageScalePct: z.number().min(10).max(100).default(42),
  imageOffsetX: z.number().int().min(-540).max(900).optional(),
  imageOffsetY: z.number().int().min(-960).max(1600).optional(),
  imageStartPct: z.number().min(0).max(95).default(0),
  imageDurationSec: z.number().min(0).max(180).default(0),
  enableHookOverlay: z.boolean().default(false),
  hookText: z.string().max(140).default(""),
  enableBadgeOverlay: z.boolean().default(false),
  badgeText: z.string().max(80).default(""),
  enableCtaOverlay: z.boolean().default(false),
  ctaText: z.string().max(140).default(""),
  textOverlays: z.array(CampaignTextOverlaySchema).max(12).default([]),
});
export type ClipOverlayConfig = z.infer<typeof ClipOverlayConfigSchema>;

export const UpdateClipSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  startMs: z.number().int().min(0).optional(),
  endMs: z.number().int().min(1000).optional(),
  layoutMode: LayoutModeSchema.optional(),
  captionPreset: CaptionPresetIdSchema.optional(),
  memeIntensity: MemeIntensitySchema.optional(),
  facecamBox: NormalizedBoxSchema.nullable().optional(),
  editedWords: z.array(EditedWordSchema).max(1200).optional(),
  memeInserts: z.array(MemeInsertOverrideSchema).optional(),
  overlayConfig: ClipOverlayConfigSchema.optional(),
  triggerRerender: z.boolean().default(false),
});

export const BillingCheckoutSchema = z.object({
  kind: z.enum(["subscription", "topup"]),
  tierId: z.enum(["creator", "streamer_pro", "agency"]).optional(),
  interval: z.enum(["monthly", "annual"]).default("monthly"),
  topupPacks: z.number().int().min(1).max(10).default(1),
});
export type BillingCheckoutInput = z.infer<typeof BillingCheckoutSchema>;

export const CreateChannelSchema = z.object({
  platform: z.enum(["kick", "twitch", "youtube", "rumble"]),
  channelHandle: z.string().min(1).max(80),
  autoClipLive: z.boolean().default(true),
  memeIntensity: MemeIntensitySchema.default("viral"),
  layoutMode: LayoutModeSchema.default("facecam_gameplay"),
  chatZscoreThreshold: z.number().min(1.5).max(8).default(3.0),
  discordWebhookUrl: z.string().url().optional().or(z.literal("")),
});

export const CreateBrandKitSchema = z.object({
  name: z.string().min(2).max(80),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#FFFFFF"),
  highlightColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#53FC18"),
  captionPresetId: CaptionPresetIdSchema.default("streamer_neon"),
  watermarkText: z.string().max(40).optional().or(z.literal("")),
  isDefault: z.boolean().default(false),
});

export const SocialPlatformSchema = z.enum(["tiktok", "youtube", "instagram"]);
export type SocialPlatform = z.infer<typeof SocialPlatformSchema>;

export const ConnectSocialAccountSchema = z.object({
  platform: SocialPlatformSchema,
  accountHandle: z.string().min(1).max(80),
  displayName: z.string().max(100).optional(),
});

export const SchedulePostSchema = z.object({
  clipId: z.string().uuid(),
  socialAccountId: z.string().uuid(),
  captionText: z.string().min(1).max(2200),
  hashtags: z.array(z.string().min(1).max(40)).max(20).default([]),
  scheduledFor: z.string().datetime().optional(),
  publishNow: z.boolean().default(false),
});

export const InviteTeamMemberSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(80),
  role: z.enum(["editor", "viewer"]).default("editor"),
});
