import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import {
  db,
  users,
  workspaces,
  workspaceMembers,
  subscriptions,
  creditLedger,
} from "./index";

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function cleanEnvVal(raw: string | undefined, fallback: string): string {
  if (!raw) return fallback;
  let val = raw.trim();
  if (val.endsWith("\\")) val = val.slice(0, -1).trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val || fallback;
}

export async function seedSuperAdmin(): Promise<void> {
  const email = cleanEnvVal(process.env.ADMIN_EMAIL, "admin@clipper.ai").toLowerCase();
  const password = cleanEnvVal(process.env.ADMIN_PASSWORD, "Admin1234!");
  const name = cleanEnvVal(process.env.ADMIN_NAME, "Super Admin");
  const unlimitedSeconds = 60 * 100000; // 100,000 processing minutes

  let [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  if (!user) {
    [user] = await db
      .insert(users)
      .values({
        email,
        name,
        passwordHash: hashPassword(password),
        isAdmin: true,
      })
      .returning();
    console.log(`[seed-admin] Created super admin user: ${email}`);
  } else {
    const updateValues: Partial<typeof users.$inferInsert> = { isAdmin: true };
    if (process.env.ADMIN_PASSWORD) {
      updateValues.passwordHash = hashPassword(password);
    }
    [user] = await db
      .update(users)
      .set(updateValues)
      .where(eq(users.id, user.id))
      .returning();
    console.log(`[seed-admin] Promoted existing user to super admin: ${email}`);
  }

  const memberships = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, user.id))
    .limit(1);

  let workspaceId = memberships[0]?.workspaceId;
  if (!workspaceId) {
    const slug = `admin-hq-${crypto.randomBytes(3).toString("hex")}`;
    const [ws] = await db
      .insert(workspaces)
      .values({
        name: "Clipper AI Admin HQ",
        slug,
        planTier: "agency",
        creditBalanceSeconds: unlimitedSeconds,
      })
      .returning();
    workspaceId = ws.id;

    await db.insert(workspaceMembers).values({
      workspaceId,
      userId: user.id,
      role: "owner",
    });
  } else {
    await db
      .update(workspaces)
      .set({
        planTier: "agency",
        creditBalanceSeconds: unlimitedSeconds,
      })
      .where(eq(workspaces.id, workspaceId));
  }

  await db
    .insert(subscriptions)
    .values({
      workspaceId,
      planTier: "agency",
      billingInterval: "monthly",
      status: "active",
      currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    })
    .onConflictDoUpdate({
      target: subscriptions.workspaceId,
      set: {
        planTier: "agency",
        status: "active",
        updatedAt: new Date(),
      },
    });

  await db
    .insert(creditLedger)
    .values({
      workspaceId,
      type: "grant",
      deltaSeconds: unlimitedSeconds,
      note: "Super Admin unlimited workspace allocation",
      idempotencyKey: `super-admin-grant:${workspaceId}`,
    })
    .onConflictDoNothing();

  console.log("");
  console.log("========================================");
  console.log("  Clipper AI Super Admin Ready!");
  console.log("----------------------------------------");
  console.log(`  Email:    ${email}`);
  console.log(`  Password: ${process.env.ADMIN_PASSWORD ? "(from ADMIN_PASSWORD)" : password}`);
  console.log("  Plan:     Agency (100,000 mins)");
  console.log("  Panel:    /admin");
  console.log("========================================");
}

seedSuperAdmin()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("[seed-admin] Failed:", err);
    process.exit(1);
  });
