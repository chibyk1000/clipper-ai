import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import {
  db,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
  creditLedger,
  brandKits,
  streamChannels,
  socialAccounts,
} from "./index";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export async function seedDemoUser(): Promise<void> {
  const email = "demo@clipper.ai";
  const password = "password123";
  const name = "Demo Creator";

  let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) {
    [user] = await db
      .insert(users)
      .values({
        email,
        name,
        passwordHash: hashPassword(password),
      })
      .returning();
    console.log(`[seed] Created user ${email}`);
  } else {
    console.log(`[seed] User ${email} already exists — ensuring workspace & sample data.`);
  }

  let [workspace] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.slug, "demo-creator-studio"))
    .limit(1);

  if (!workspace) {
    [workspace] = await db
      .insert(workspaces)
      .values({
        name: "Demo Creator Studio",
        slug: "demo-creator-studio",
        planTier: "streamer_pro",
        creditBalanceSeconds: 45000, // 750 processing minutes
      })
      .returning();
    console.log(`[seed] Created workspace "${workspace.name}" (Streamer Pro · 750 mins).`);
  }

  await db
    .insert(workspaceMembers)
    .values({
      workspaceId: workspace.id,
      userId: user.id,
      role: "owner",
    })
    .onConflictDoNothing();

  await db
    .insert(subscriptions)
    .values({
      workspaceId: workspace.id,
      planTier: "streamer_pro",
      billingInterval: "annual",
      status: "active",
      currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    })
    .onConflictDoNothing();

  await db
    .insert(creditLedger)
    .values({
      workspaceId: workspace.id,
      type: "grant",
      deltaSeconds: 45000,
      note: "Seeded Streamer Pro workspace grant (750 mins)",
      idempotencyKey: `seed-grant:${workspace.id}`,
    })
    .onConflictDoNothing();

  const existingKits = await db
    .select({ id: brandKits.id })
    .from(brandKits)
    .where(eq(brandKits.workspaceId, workspace.id))
    .limit(1);

  if (existingKits.length === 0) {
    await db.insert(brandKits).values({
      workspaceId: workspace.id,
      name: "Kick Neon Brand Kit",
      primaryColor: "#FFFFFF",
      highlightColor: "#53FC18",
      captionPresetId: "streamer_neon",
      watermarkText: "@democlips",
      isDefault: true,
    });
  }

  const existingChannels = await db
    .select({ id: streamChannels.id })
    .from(streamChannels)
    .where(eq(streamChannels.workspaceId, workspace.id))
    .limit(1);

  if (existingChannels.length === 0) {
    await db.insert(streamChannels).values([
      {
        workspaceId: workspace.id,
        platform: "kick",
        channelHandle: "xqc",
        autoClipLive: true,
        defaultLayoutMode: "facecam_gameplay",
        defaultMemeIntensity: "viral",
        defaultFacecamBox: { x: 0.72, y: 0.04, w: 0.25, h: 0.30 },
        triggerSettings: { chatZscoreThreshold: 3.0 },
      },
      {
        workspaceId: workspace.id,
        platform: "twitch",
        channelHandle: "kaicenat",
        autoClipLive: true,
        defaultLayoutMode: "facecam_gameplay",
        defaultMemeIntensity: "viral",
        defaultFacecamBox: { x: 0.03, y: 0.64, w: 0.26, h: 0.31 },
        triggerSettings: { chatZscoreThreshold: 3.0 },
      },
    ]);
  }

  const existingSocials = await db
    .select({ id: socialAccounts.id })
    .from(socialAccounts)
    .where(eq(socialAccounts.workspaceId, workspace.id))
    .limit(1);

  if (existingSocials.length === 0) {
    await db.insert(socialAccounts).values([
      {
        workspaceId: workspace.id,
        platform: "tiktok",
        accountHandle: "demo_clips",
        displayName: "@demo_clips",
        status: "connected",
      },
      {
        workspaceId: workspace.id,
        platform: "youtube",
        accountHandle: "demo_shorts",
        displayName: "@demo_shorts",
        status: "connected",
      },
    ]);
  }

  console.log("\n[seed] Demo account ready!");
  console.log(`       Email:    ${email}`);
  console.log(`       Password: ${password}`);
}

seedDemoUser()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed] Failed to seed demo user:", err);
    process.exit(1);
  });
