import Stripe from "stripe";
import { eq, sql } from "drizzle-orm";
import { db, workspaces, subscriptions, creditLedger } from "@clipper/db";
import {
  getTierById,
  getPlanMonthlyGrantSeconds,
  TOPUP_PACK_MINUTES,
} from "@clipper/shared";

let cachedStripe: Stripe | null | undefined;

export function getStripeClient(): Stripe | null {
  if (cachedStripe !== undefined) return cachedStripe;
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) {
    cachedStripe = null;
    return null;
  }
  cachedStripe = new Stripe(key);
  return cachedStripe;
}

export async function applySubscriptionUpgrade(params: {
  workspaceId: string;
  tierId: "creator" | "streamer_pro" | "agency";
  interval: "monthly" | "annual";
  idempotencyKey: string;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  currentPeriodEnd?: Date | null;
}): Promise<{ grantedSeconds: number }> {
  const tier = getTierById(params.tierId);
  const grantSeconds = getPlanMonthlyGrantSeconds(tier.id);
  const periodEnd =
    params.currentPeriodEnd ??
    new Date(Date.now() + (params.interval === "annual" ? 365 : 30) * 24 * 60 * 60 * 1000);

  await db
    .insert(subscriptions)
    .values({
      workspaceId: params.workspaceId,
      stripeCustomerId: params.stripeCustomerId ?? null,
      stripeSubscriptionId: params.stripeSubscriptionId ?? null,
      planTier: tier.id,
      billingInterval: params.interval,
      status: "active",
      currentPeriodEnd: periodEnd,
    })
    .onConflictDoUpdate({
      target: subscriptions.workspaceId,
      set: {
        stripeCustomerId: params.stripeCustomerId ?? undefined,
        stripeSubscriptionId: params.stripeSubscriptionId ?? undefined,
        planTier: tier.id,
        billingInterval: params.interval,
        status: "active",
        currentPeriodEnd: periodEnd,
        updatedAt: new Date(),
      },
    });

  await db
    .update(workspaces)
    .set({ planTier: tier.id })
    .where(eq(workspaces.id, params.workspaceId));

  const inserted = await db
    .insert(creditLedger)
    .values({
      workspaceId: params.workspaceId,
      type: "grant",
      deltaSeconds: grantSeconds,
      note: `${tier.name} plan (${params.interval}) — +${tier.monthlyMinutes} mins`,
      idempotencyKey: params.idempotencyKey,
    })
    .onConflictDoNothing({ target: creditLedger.idempotencyKey })
    .returning({ id: creditLedger.id });

  if (inserted.length > 0) {
    await db
      .update(workspaces)
      .set({
        creditBalanceSeconds: sql`${workspaces.creditBalanceSeconds} + ${grantSeconds}`,
      })
      .where(eq(workspaces.id, params.workspaceId));
  }

  return { grantedSeconds: inserted.length > 0 ? grantSeconds : 0 };
}

export async function applyTopupCredits(params: {
  workspaceId: string;
  packs: number;
  idempotencyKey: string;
}): Promise<{ grantedSeconds: number }> {
  const minutes = params.packs * TOPUP_PACK_MINUTES;
  const grantSeconds = minutes * 60;

  const inserted = await db
    .insert(creditLedger)
    .values({
      workspaceId: params.workspaceId,
      type: "topup",
      deltaSeconds: grantSeconds,
      note: `Credit top-up (${params.packs} pack${params.packs > 1 ? "s" : ""} · +${minutes} mins)`,
      idempotencyKey: params.idempotencyKey,
    })
    .onConflictDoNothing({ target: creditLedger.idempotencyKey })
    .returning({ id: creditLedger.id });

  if (inserted.length > 0) {
    await db
      .update(workspaces)
      .set({
        creditBalanceSeconds: sql`${workspaces.creditBalanceSeconds} + ${grantSeconds}`,
      })
      .where(eq(workspaces.id, params.workspaceId));
  }

  return { grantedSeconds: inserted.length > 0 ? grantSeconds : 0 };
}

export async function cancelWorkspaceSubscription(workspaceId: string): Promise<void> {
  await db
    .update(subscriptions)
    .set({ status: "canceled", planTier: "free", updatedAt: new Date() })
    .where(eq(subscriptions.workspaceId, workspaceId));

  await db
    .update(workspaces)
    .set({ planTier: "free" })
    .where(eq(workspaces.id, workspaceId));
}
