import { z } from "zod";

export type GenerativeMediaKind = "image" | "video";

export interface GenerativeModelSpec {
  id:
    | "flux-schnell"
    | "wan-2.2"
    | "ltx-video"
    | "nano-banana-pro"
    | "nano-banana-2"
    | "seedance-2.5"
    | "kling-4.0"
    | "wan-3";
  name: string;
  vendor: string;
  license: string;
  selfHosted: boolean;
  kind: GenerativeMediaKind;
  defaultResolution: string;
  supportedResolutions: string[];
  aspectRatios: string[];
  supportsImageToVideo: boolean;
  creditCost: number;
  badge: string;
  description: string;
  minTier: "free" | "creator" | "streamer_pro" | "agency";
  hfRepoId?: string;
}

export const GENERATIVE_MODELS: GenerativeModelSpec[] = [
  {
    id: "flux-schnell",
    name: "FLUX.1 [schnell]",
    vendor: "Black Forest Labs",
    license: "Apache 2.0",
    selfHosted: true,
    kind: "image",
    defaultResolution: "1K",
    supportedResolutions: ["1K", "2K"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: false,
    creditCost: 1,
    badge: "Open Source · 4-Step",
    description: "Self-hosted Apache 2.0 image generator — renders sharp thumbnails & story frames in ~4 seconds on L4 GPU.",
    minTier: "free",
    hfRepoId: "black-forest-labs/FLUX.1-schnell",
  },
  {
    id: "wan-2.2",
    name: "Wan 2.2 (5B)",
    vendor: "Alibaba Tongyi",
    license: "Apache 2.0",
    selfHosted: true,
    kind: "video",
    defaultResolution: "720p",
    supportedResolutions: ["480p", "720p"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: true,
    creditCost: 3,
    badge: "Open Source · T2V & I2V",
    description: "Flagship Apache 2.0 open-weights video generator fitting cleanly on a single 24 GB NVIDIA L4 GPU.",
    minTier: "free",
    hfRepoId: "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
  },
  {
    id: "ltx-video",
    name: "LTX-Video",
    vendor: "Lightricks",
    license: "Open Weights",
    selfHosted: true,
    kind: "video",
    defaultResolution: "480p",
    supportedResolutions: ["480p", "720p"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: true,
    creditCost: 2,
    badge: "Open Source · Ultra-Fast",
    description: "Real-time distilled open-weights video generator ideal for rapid meme cutaways and high-volume shorts.",
    minTier: "free",
    hfRepoId: "Lightricks/LTX-Video",
  },
  {
    id: "nano-banana-pro",
    name: "Nano Banana Pro",
    vendor: "Google · Runware",
    license: "API",
    selfHosted: false,
    kind: "image",
    defaultResolution: "2K",
    supportedResolutions: ["1K", "2K"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: false,
    creditCost: 2,
    badge: "Runware · 2K Image",
    description: "2K photorealistic & typography-sharp thumbnails via Runware (or Google Gemini API).",
    minTier: "free",
  },
  {
    id: "nano-banana-2",
    name: "Nano Banana 2",
    vendor: "Google · Runware",
    license: "API",
    selfHosted: false,
    kind: "image",
    defaultResolution: "2K",
    supportedResolutions: ["1K", "2K"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: false,
    creditCost: 1,
    badge: "Runware · Fast 2K",
    description: "Fast 2K Flash image generation for viral thumbnails and faceless story frames via Runware.",
    minTier: "free",
  },
  {
    id: "seedance-2.5",
    name: "Seedance 2.5",
    vendor: "ByteDance · Runware",
    license: "API",
    selfHosted: false,
    kind: "video",
    defaultResolution: "480p",
    supportedResolutions: ["480p", "720p"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: true,
    creditCost: 5,
    badge: "Runware · 480p Fast",
    description: "Expressive high-motion 480p/720p video generation via Runware serverless API.",
    minTier: "free",
  },
  {
    id: "kling-4.0",
    name: "Kling 4.0",
    vendor: "Kuaishou · Runware",
    license: "API",
    selfHosted: false,
    kind: "video",
    defaultResolution: "720p",
    supportedResolutions: ["720p", "1080p"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: true,
    creditCost: 8,
    badge: "Runware · 720p Pro",
    description: "Cinematic 720p/1080p motion & physics video generation via Runware serverless API.",
    minTier: "free",
  },
  {
    id: "wan-3",
    name: "Wan 3",
    vendor: "Alibaba · Runware",
    license: "API",
    selfHosted: false,
    kind: "video",
    defaultResolution: "720p",
    supportedResolutions: ["480p", "720p", "1080p"],
    aspectRatios: ["9:16", "16:9", "1:1"],
    supportsImageToVideo: true,
    creditCost: 6,
    badge: "Runware · 720p",
    description: "Alibaba Wan 3 video generator with crisp camera dynamics via Runware serverless API.",
    minTier: "free",
  },
];

export function getGenerativeModel(id: string): GenerativeModelSpec | undefined {
  return GENERATIVE_MODELS.find((m) => m.id === id);
}

export const CreateGenerationSchema = z.object({
  modelId: z.enum([
    "flux-schnell",
    "wan-2.2",
    "ltx-video",
    "nano-banana-pro",
    "nano-banana-2",
    "seedance-2.5",
    "kling-4.0",
    "wan-3",
  ]),
  prompt: z.string().min(3).max(1200),
  resolution: z.string().min(2).max(16).optional(),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
  durationSeconds: z.number().int().min(3).max(15).default(5),
  referenceImageKey: z.string().optional(),
  saveToMemeLibrary: z.boolean().default(false),
});
export type CreateGenerationInput = z.infer<typeof CreateGenerationSchema>;

export const FacelessTemplateSchema = z.enum([
  "video_story",
  "text_story",
  "commentary",
  "viral_ranking",
  "split_screen",
]);
export type FacelessTemplate = z.infer<typeof FacelessTemplateSchema>;

export const FACELESS_TEMPLATES: Array<{
  id: FacelessTemplate;
  name: string;
  tagline: string;
  recommendedModel: "wan-2.2" | "ltx-video";
}> = [
  {
    id: "video_story",
    name: "AI Video Story",
    tagline: "Wan 2.2 scenes + Kokoro-82M open-source voiceover + karaoke captions",
    recommendedModel: "wan-2.2",
  },
  {
    id: "text_story",
    name: "Viral Text Story",
    tagline: "Animated chat drama over LTX-Video motion + Kokoro narration",
    recommendedModel: "ltx-video",
  },
  {
    id: "commentary",
    name: "Faceless Commentary",
    tagline: "Hook script + energetic Kokoro voiceover + punchy B-roll & memes",
    recommendedModel: "wan-2.2",
  },
  {
    id: "viral_ranking",
    name: "Top 5 Viral Ranking",
    tagline: "Countdown badge overlay (5 → 1) with rapid pacing and kinetic captions",
    recommendedModel: "ltx-video",
  },
  {
    id: "split_screen",
    name: "Split-Screen Retention",
    tagline: "Top AI story canvas + bottom retention feed with word-synced captions",
    recommendedModel: "wan-2.2",
  },
];

export const CreateFacelessShortSchema = z.object({
  title: z.string().min(2).max(140),
  template: FacelessTemplateSchema,
  topicOrScript: z.string().min(5).max(3000),
  videoModelId: z
    .enum(["wan-2.2", "ltx-video", "seedance-2.5", "kling-4.0", "wan-3"])
    .default("wan-2.2"),
  imageModelId: z
    .enum(["flux-schnell", "nano-banana-pro", "nano-banana-2"])
    .default("flux-schnell"),
  voicePreset: z
    .enum(["hype_male", "story_narrator", "calm_female", "meme_chaotic"])
    .default("hype_male"),
  captionPreset: z
    .enum(["hormozi_pop", "streamer_neon", "highlight_box", "minimal_clean"])
    .default("hormozi_pop"),
  durationSeconds: z.number().int().min(10).max(60).default(20),
});
export type CreateFacelessShortInput = z.infer<typeof CreateFacelessShortSchema>;
