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

export const ProjectSettingsSchema = z.object({
  targetClipCount: z.number().int().min(1).max(15).default(3),
  minClipSeconds: z.number().int().min(10).max(90).default(15),
  maxClipSeconds: z.number().int().min(15).max(180).default(60),
  layoutMode: LayoutModeSchema.default("auto"),
  memeIntensity: MemeIntensitySchema.default("viral"),
  captionPreset: CaptionPresetIdSchema.default("streamer_neon"),
  topicPrompt: z.string().max(300).optional(),
  facecamBox: NormalizedBoxSchema.optional(),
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
