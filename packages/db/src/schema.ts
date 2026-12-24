import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  real,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)]
);

export const workspaces = pgTable("workspaces", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  planTier: text("plan_tier").notNull().default("free"),
  creditBalanceSeconds: integer("credit_balance_seconds").notNull().default(3600),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull().default("owner"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("workspace_members_unique_idx").on(t.workspaceId, t.userId)]
);

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").defaultRandom().primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .unique()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  planTier: text("plan_tier").notNull().default("free"),
  billingInterval: text("billing_interval").notNull().default("monthly"), // monthly | annual
  status: text("status").notNull().default("active"), // active | trialing | past_due | canceled
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectId: uuid("project_id"),
    type: text("type").notNull(), // grant | reserve | settle | refund | topup
    deltaSeconds: integer("delta_seconds").notNull(),
    note: text("note"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("credit_ledger_workspace_idx").on(t.workspaceId)]
);

export const streamChannels = pgTable(
  "stream_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // kick | twitch | youtube | rumble
    channelHandle: text("channel_handle").notNull(),
    autoClipLive: boolean("auto_clip_live").notNull().default(true),
    isLive: boolean("is_live").notNull().default(false),
    defaultLayoutMode: text("default_layout_mode").notNull().default("facecam_gameplay"),
    defaultMemeIntensity: text("default_meme_intensity").notNull().default("viral"),
    defaultFacecamBox: jsonb("default_facecam_box").$type<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(),
    triggerSettings: jsonb("trigger_settings")
      .$type<{
        chatZscoreThreshold: number;
        discordWebhookUrl?: string;
      }>()
      .notNull()
      .default({ chatZscoreThreshold: 3.0 }),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("stream_channels_workspace_idx").on(t.workspaceId)]
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    streamChannelId: uuid("stream_channel_id").references(() => streamChannels.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    sourceType: text("source_type").notNull(), // upload | kick_vod | kick_live | twitch_vod | twitch_live | youtube | rumble | direct_url
    sourceUrl: text("source_url"),
    sourceR2Key: text("source_r2_key"),
    transcriptR2Key: text("transcript_r2_key"),
    durationSeconds: integer("duration_seconds"),
    status: text("status").notNull().default("QUEUED"),
    progress: integer("progress").notNull().default(0),
    stageMessage: text("stage_message").default("Waiting for AI worker"),
    errorMessage: text("error_message"),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("projects_workspace_idx").on(t.workspaceId),
    index("projects_status_idx").on(t.status),
  ]
);

export const pipelineJobs = pgTable(
  "pipeline_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    clipId: uuid("clip_id"),
    jobType: text("job_type").notNull().default("process_project"), // process_project | rerender_clip
    status: text("status").notNull().default("pending"), // pending | running | completed | failed
    attempts: integer("attempts").notNull().default(0),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text("error_message"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("pipeline_jobs_status_idx").on(t.status)]
);

export const hypeEvents = pgTable(
  "hype_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    timestampMs: integer("timestamp_ms").notNull(),
    chatZscore: real("chat_zscore").notNull().default(0),
    audioHypeScore: real("audio_hype_score").notNull().default(0),
    visualActionScore: real("visual_action_score").notNull().default(0),
    triggerReason: text("trigger_reason").notNull(),
    promotedToClip: boolean("promoted_to_clip").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("hype_events_project_idx").on(t.projectId)]
);

export const memeAssets = pgTable(
  "meme_assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id").references(() => workspaces.id, { onDelete: "cascade" }),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    category: text("category").notNull(), // shock | fail | roast | awkward | hype | cap
    insertMode: text("insert_mode").notNull().default("cutaway_full"), // cutaway_full | greenscreen_chroma | pip_overlay
    chromaKeyHex: text("chroma_key_hex"),
    durationMs: integer("duration_ms").notNull().default(1800),
    videoR2Key: text("video_r2_key").notNull(),
    thumbnailR2Key: text("thumbnail_r2_key"),
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    intentEmbedding: jsonb("intent_embedding").$type<number[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("meme_assets_category_idx").on(t.category)]
);

export const clips = pgTable(
  "clips",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    hookSummary: text("hook_summary"),
    startMs: integer("start_ms").notNull(),
    endMs: integer("end_ms").notNull(),
    catchScore: integer("catch_score").notNull().default(80),
    scoreBreakdown: jsonb("score_breakdown")
      .$type<{
        hookNarrative: number;
        audioHype: number;
        visualAction: number;
        chatVelocity: number;
        rationale: string;
      }>()
      .notNull(),
    layoutMode: text("layout_mode").notNull().default("facecam_gameplay"),
    facecamBox: jsonb("facecam_box").$type<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(),
    cropKeyframes: jsonb("crop_keyframes").$type<Array<{ tMs: number; cx: number }>>(),
    captionStyle: jsonb("caption_style")
      .$type<{
        presetId: string;
        overlayConfig?: Record<string, unknown>;
      }>()
      .notNull()
      .default({ presetId: "streamer_neon" }),
    editedWords: jsonb("edited_words").$type<
      Array<{ text: string; startMs: number; endMs: number; speaker?: string }>
    >(),
    memeIntensity: text("meme_intensity").notNull().default("viral"),
    videoR2Key: text("video_r2_key"),
    thumbnailR2Key: text("thumbnail_r2_key"),
    renderStatus: text("render_status").notNull().default("pending"), // pending | rendering | ready | failed
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("clips_project_idx").on(t.projectId)]
);

export const clipMemeInserts = pgTable(
  "clip_meme_inserts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clipId: uuid("clip_id")
      .notNull()
      .references(() => clips.id, { onDelete: "cascade" }),
    memeAssetId: uuid("meme_asset_id")
      .notNull()
      .references(() => memeAssets.id, { onDelete: "cascade" }),
    triggerMs: integer("trigger_ms").notNull(),
    durationMs: integer("duration_ms").notNull(),
    insertMode: text("insert_mode").notNull().default("cutaway_full"),
    audioMixMode: text("audio_mix_mode").notNull().default("duck_original"),
    positionBox: jsonb("position_box").$type<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(),
    aiRationale: text("ai_rationale"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("clip_meme_inserts_clip_idx").on(t.clipId)]
);

export const brandKits = pgTable(
  "brand_kits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    primaryColor: text("primary_color").notNull().default("#FFFFFF"),
    highlightColor: text("highlight_color").notNull().default("#53FC18"),
    captionPresetId: text("caption_preset_id").notNull().default("streamer_neon"),
    watermarkText: text("watermark_text"),
    logoR2Key: text("logo_r2_key"),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("brand_kits_workspace_idx").on(t.workspaceId)]
);

export const socialAccounts = pgTable(
  "social_accounts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // tiktok | youtube | instagram
    accountHandle: text("account_handle").notNull(),
    displayName: text("display_name"),
    status: text("status").notNull().default("connected"), // connected | expired
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("social_accounts_workspace_idx").on(t.workspaceId)]
);

export const scheduledPosts = pgTable(
  "scheduled_posts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clipId: uuid("clip_id")
      .notNull()
      .references(() => clips.id, { onDelete: "cascade" }),
    socialAccountId: uuid("social_account_id")
      .notNull()
      .references(() => socialAccounts.id, { onDelete: "cascade" }),
    platform: text("platform").notNull(), // tiktok | youtube | instagram
    captionText: text("caption_text").notNull(),
    hashtags: jsonb("hashtags").$type<string[]>().notNull().default([]),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status").notNull().default("scheduled"), // scheduled | publishing | published | failed
    publishedUrl: text("published_url"),
    errorMessage: text("error_message"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("scheduled_posts_workspace_idx").on(t.workspaceId),
    index("scheduled_posts_status_idx").on(t.status),
  ]
);

export const clipShareLinks = pgTable(
  "clip_share_links",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clipId: uuid("clip_id")
      .notNull()
      .unique()
      .references(() => clips.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    allowDownload: boolean("allow_download").notNull().default(true),
    viewsCount: integer("views_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("clip_share_links_token_idx").on(t.token)]
);

export const clipFeedbackEvents = pgTable(
  "clip_feedback_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    clipId: uuid("clip_id")
      .notNull()
      .references(() => clips.id, { onDelete: "cascade" }),
    signal: text("signal").notNull(), // export | publish | approve | discard | meme_edit
    scoreDelta: real("score_delta").notNull().default(1.0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("clip_feedback_workspace_idx").on(t.workspaceId)]
);

export const aiGenerations = pgTable(
  "ai_generations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    modelId: text("model_id").notNull(), // nano-banana-pro | nano-banana-2 | seedance-2.5 | kling-4.0 | wan-3
    kind: text("kind").notNull(), // image | video
    prompt: text("prompt").notNull(),
    resolution: text("resolution").notNull(),
    aspectRatio: text("aspect_ratio").notNull().default("9:16"),
    durationSeconds: integer("duration_seconds"),
    referenceImageKey: text("reference_image_key"),
    outputR2Key: text("output_r2_key"),
    thumbnailR2Key: text("thumbnail_r2_key"),
    providerUsed: text("provider_used"),
    creditCost: integer("credit_cost").notNull().default(2),
    status: text("status").notNull().default("queued"), // queued | generating | completed | failed
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("ai_generations_workspace_idx").on(t.workspaceId)]
);

export const facelessShorts = pgTable(
  "faceless_shorts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    template: text("template").notNull(), // video_story | text_story | commentary | viral_ranking | split_screen
    topicOrScript: text("topic_or_script").notNull(),
    generatedScript: text("generated_script"),
    videoModelId: text("video_model_id").notNull().default("seedance-2.5"),
    imageModelId: text("image_model_id").notNull().default("nano-banana-2"),
    voicePreset: text("voice_preset").notNull().default("hype_male"),
    captionPreset: text("caption_preset").notNull().default("hormozi_pop"),
    durationSeconds: integer("duration_seconds").notNull().default(20),
    videoR2Key: text("video_r2_key"),
    thumbnailR2Key: text("thumbnail_r2_key"),
    status: text("status").notNull().default("queued"), // queued | scripting | generating | rendering | completed | failed
    progress: integer("progress").notNull().default(5),
    stageMessage: text("stage_message").default("Queued for Faceless Shorts engine"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("faceless_shorts_workspace_idx").on(t.workspaceId)]
);

export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    requirementsText: text("requirements_text").notNull(),
    status: text("status").notNull().default("ready"), // drafting | ready | failed
    aiModelUsed: text("ai_model_used"),
    imageModelId: text("image_model_id").notNull().default("flux-schnell"),
    draftPlan: jsonb("draft_plan")
      .$type<{
        summary: string;
        brandName: string;
        contentFilter?: string;
        requiredMentions?: string[];
        hookText: string;
        badgeText: string;
        ctaText: string;
        enableHookOverlay?: boolean;
        enableBadgeOverlay?: boolean;
        enableCtaOverlay?: boolean;
        enableImageOverlay?: boolean;
        captionTemplate: string;
        youtubeTitleTemplate?: string;
        hashtags: string[];
        doRules?: string[];
        dontRules?: string[];
        customRules?: Array<{
          category: string;
          rule: string;
          severity: "required" | "avoid" | "tip";
        }>;
        checklist: string[];
        referenceLinks?: Array<{ label: string; url: string }>;
        recommendedMinSeconds?: number;
        recommendedMaxSeconds?: number;
        recommendedLayoutMode?: "auto" | "facecam_gameplay" | "single_track" | "split_duo" | "fill_blur";
        recommendedMemeIntensity?: "off" | "subtle" | "viral";
        imagePrompt: string;
        imagePlacement:
          | "top_left_watermark"
          | "top_right_watermark"
          | "bottom_left_watermark"
          | "bottom_right_watermark"
          | "top_center"
          | "bottom_center"
          | "center"
          | "top_banner"
          | "bottom_card"
          | "top_right_badge"
          | "end_card";
        imageOpacity?: number;
        imageScalePct?: number;
        imageOffsetX?: number;
        imageOffsetY?: number;
        imageStartPct: number;
        imageDurationSec: number;
        textOverlays: Array<{
          kind: "hook" | "badge" | "cta" | "callout";
          text: string;
          position: "top" | "center" | "bottom";
          startSec: number;
          durationSec: number;
        }>;
      }>()
      .notNull(),
    generatedImageR2Key: text("generated_image_r2_key"),
    generatedThumbR2Key: text("generated_thumb_r2_key"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("campaigns_workspace_idx").on(t.workspaceId)]
);
