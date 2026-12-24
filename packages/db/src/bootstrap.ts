import { Pool } from "pg";
import { getDatabaseUrl, getPool } from "./client";

const BOOTSTRAP_SQL = `
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);

CREATE TABLE IF NOT EXISTS workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  plan_tier TEXT NOT NULL DEFAULT 'free',
  credit_balance_seconds INTEGER NOT NULL DEFAULT 3600,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_members_unique_idx ON workspace_members(workspace_id, user_id);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL UNIQUE REFERENCES workspaces(id) ON DELETE CASCADE,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT UNIQUE,
  plan_tier TEXT NOT NULL DEFAULT 'free',
  billing_interval TEXT NOT NULL DEFAULT 'monthly',
  status TEXT NOT NULL DEFAULT 'active',
  current_period_end TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id UUID,
  type TEXT NOT NULL,
  delta_seconds INTEGER NOT NULL,
  note TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS credit_ledger_workspace_idx ON credit_ledger(workspace_id);

CREATE TABLE IF NOT EXISTS stream_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  channel_handle TEXT NOT NULL,
  auto_clip_live BOOLEAN NOT NULL DEFAULT TRUE,
  is_live BOOLEAN NOT NULL DEFAULT FALSE,
  default_layout_mode TEXT NOT NULL DEFAULT 'facecam_gameplay',
  default_meme_intensity TEXT NOT NULL DEFAULT 'viral',
  default_facecam_box JSONB,
  trigger_settings JSONB NOT NULL DEFAULT '{"chatZscoreThreshold": 3.0}'::jsonb,
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stream_channels_workspace_idx ON stream_channels(workspace_id);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  stream_channel_id UUID REFERENCES stream_channels(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_url TEXT,
  source_r2_key TEXT,
  transcript_r2_key TEXT,
  duration_seconds INTEGER,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  progress INTEGER NOT NULL DEFAULT 0,
  stage_message TEXT DEFAULT 'Waiting for AI worker',
  error_message TEXT,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS projects_workspace_idx ON projects(workspace_id);
CREATE INDEX IF NOT EXISTS projects_status_idx ON projects(status);

CREATE TABLE IF NOT EXISTS pipeline_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  clip_id UUID,
  job_type TEXT NOT NULL DEFAULT 'process_project',
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pipeline_jobs_status_idx ON pipeline_jobs(status);

CREATE TABLE IF NOT EXISTS hype_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  timestamp_ms INTEGER NOT NULL,
  chat_zscore REAL NOT NULL DEFAULT 0,
  audio_hype_score REAL NOT NULL DEFAULT 0,
  visual_action_score REAL NOT NULL DEFAULT 0,
  trigger_reason TEXT NOT NULL,
  promoted_to_clip BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS hype_events_project_idx ON hype_events(project_id);

CREATE TABLE IF NOT EXISTS meme_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  insert_mode TEXT NOT NULL DEFAULT 'cutaway_full',
  chroma_key_hex TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 1800,
  video_r2_key TEXT NOT NULL,
  thumbnail_r2_key TEXT,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  intent_embedding JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS meme_assets_category_idx ON meme_assets(category);

CREATE TABLE IF NOT EXISTS clips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  hook_summary TEXT,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  catch_score INTEGER NOT NULL DEFAULT 80,
  score_breakdown JSONB NOT NULL,
  layout_mode TEXT NOT NULL DEFAULT 'facecam_gameplay',
  facecam_box JSONB,
  crop_keyframes JSONB,
  caption_style JSONB NOT NULL DEFAULT '{"presetId": "streamer_neon"}'::jsonb,
  edited_words JSONB,
  meme_intensity TEXT NOT NULL DEFAULT 'viral',
  video_r2_key TEXT,
  thumbnail_r2_key TEXT,
  render_status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clips_project_idx ON clips(project_id);

CREATE TABLE IF NOT EXISTS clip_meme_inserts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clip_id UUID NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  meme_asset_id UUID NOT NULL REFERENCES meme_assets(id) ON DELETE CASCADE,
  trigger_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  insert_mode TEXT NOT NULL DEFAULT 'cutaway_full',
  audio_mix_mode TEXT NOT NULL DEFAULT 'duck_original',
  position_box JSONB,
  ai_rationale TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clip_meme_inserts_clip_idx ON clip_meme_inserts(clip_id);

CREATE TABLE IF NOT EXISTS brand_kits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  primary_color TEXT NOT NULL DEFAULT '#FFFFFF',
  highlight_color TEXT NOT NULL DEFAULT '#53FC18',
  caption_preset_id TEXT NOT NULL DEFAULT 'streamer_neon',
  watermark_text TEXT,
  logo_r2_key TEXT,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS brand_kits_workspace_idx ON brand_kits(workspace_id);

CREATE TABLE IF NOT EXISTS social_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  account_handle TEXT NOT NULL,
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS social_accounts_workspace_idx ON social_accounts(workspace_id);

CREATE TABLE IF NOT EXISTS scheduled_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  clip_id UUID NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  social_account_id UUID NOT NULL REFERENCES social_accounts(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  caption_text TEXT NOT NULL,
  hashtags JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  published_url TEXT,
  error_message TEXT,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS scheduled_posts_workspace_idx ON scheduled_posts(workspace_id);
CREATE INDEX IF NOT EXISTS scheduled_posts_status_idx ON scheduled_posts(status);

CREATE TABLE IF NOT EXISTS clip_share_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clip_id UUID NOT NULL UNIQUE REFERENCES clips(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  allow_download BOOLEAN NOT NULL DEFAULT TRUE,
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clip_share_links_token_idx ON clip_share_links(token);

CREATE TABLE IF NOT EXISTS clip_feedback_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  clip_id UUID NOT NULL REFERENCES clips(id) ON DELETE CASCADE,
  signal TEXT NOT NULL,
  score_delta REAL NOT NULL DEFAULT 1.0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS clip_feedback_workspace_idx ON clip_feedback_events(workspace_id);

CREATE TABLE IF NOT EXISTS ai_generations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  resolution TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT '9:16',
  duration_seconds INTEGER,
  reference_image_key TEXT,
  output_r2_key TEXT,
  thumbnail_r2_key TEXT,
  provider_used TEXT,
  credit_cost INTEGER NOT NULL DEFAULT 2,
  status TEXT NOT NULL DEFAULT 'queued',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ai_generations_workspace_idx ON ai_generations(workspace_id);

CREATE TABLE IF NOT EXISTS faceless_shorts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  template TEXT NOT NULL,
  topic_or_script TEXT NOT NULL,
  generated_script TEXT,
  video_model_id TEXT NOT NULL DEFAULT 'wan-2.2',
  image_model_id TEXT NOT NULL DEFAULT 'flux-schnell',
  voice_preset TEXT NOT NULL DEFAULT 'hype_male',
  caption_preset TEXT NOT NULL DEFAULT 'hormozi_pop',
  duration_seconds INTEGER NOT NULL DEFAULT 20,
  video_r2_key TEXT,
  thumbnail_r2_key TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  progress INTEGER NOT NULL DEFAULT 5,
  stage_message TEXT DEFAULT 'Queued for Faceless Shorts engine',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS faceless_shorts_workspace_idx ON faceless_shorts(workspace_id);

CREATE TABLE IF NOT EXISTS campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  requirements_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  ai_model_used TEXT,
  image_model_id TEXT NOT NULL DEFAULT 'flux-schnell',
  draft_plan JSONB NOT NULL DEFAULT '{}'::jsonb,
  generated_image_r2_key TEXT,
  generated_thumb_r2_key TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS campaigns_workspace_idx ON campaigns(workspace_id);
`;

async function ensureDatabaseExists(): Promise<void> {
  const dbUrl = new URL(getDatabaseUrl());
  const host = dbUrl.hostname.toLowerCase();
  const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const dbName = dbUrl.pathname.replace(/^\//, "");
  if (!isLocal || !dbName || dbName === "postgres") return;

  const adminUrl = new URL(dbUrl.toString());
  adminUrl.pathname = "/postgres";
  const adminPool = new Pool({ connectionString: adminUrl.toString(), max: 1 });
  try {
    const res = await adminPool.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [dbName]
    );
    if (res.rowCount === 0) {
      const safeName = dbName.replace(/"/g, '""');
      await adminPool.query(`CREATE DATABASE "${safeName}"`);
      console.log(`[db] Created database "${dbName}".`);
    }
  } catch (err) {
    console.warn("[db] Skipping auto-CREATE DATABASE:", (err as Error).message);
  } finally {
    await adminPool.end();
  }
}

export async function bootstrapDatabase(): Promise<void> {
  await ensureDatabaseExists();
  const pool = getPool();
  await pool.query(BOOTSTRAP_SQL);
}

const isDirectRun = process.argv[1]?.endsWith("bootstrap.ts");
if (isDirectRun) {
  bootstrapDatabase()
    .then(() => {
      console.log("[db] Schema bootstrapped successfully.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("[db] Failed to bootstrap database:", err);
      process.exit(1);
    });
}
