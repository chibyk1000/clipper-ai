import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, subscriptions } from "@clipper/db";
import {
  BillingCheckoutSchema,
  getTierById,
  TOPUP_PACK_MINUTES,
  TOPUP_PACK_PRICE_USD,
} from "@clipper/shared";
import { getAuthContext } from "@/lib/auth";
import {
  applySubscriptionUpgrade,
  applyTopupCredits,
  getStripeClient,
} from "@/lib/billing";

export async function POST(req: Request) {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = BillingCheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid checkout payload" },
      { status: 400 }
    );
  }

  const { kind, tierId, interval, topupPacks } = parsed.data;
  if (kind === "subscription" && !tierId) {
    return NextResponse.json({ error: "tierId is required for subscriptions" }, { status: 400 });
  }

  const stripe = getStripeClient();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const billingMode =
    process.env.BILLING_MODE?.trim().toLowerCase() ||
    (stripe ? "stripe" : process.env.NODE_ENV === "production" ? "beta" : "sandbox");

  if (billingMode === "beta") {
    return NextResponse.json(
      {
        error:
          "Paid upgrades are launching soon. During Free Beta, every workspace starts with 60 free processing minutes.",
      },
      { status: 503 }
    );
  }

  // Local dev sandbox mode when BILLING_MODE=sandbox (or dev without Stripe):
  // applies the exact same atomic DB & credit_ledger grant immediately!
  if (!stripe) {
    const devKey = `dev-checkout:${auth.workspace.id}:${Date.now()}:${crypto.randomBytes(3).toString("hex")}`;
    if (kind === "topup") {
      const res = await applyTopupCredits({
        workspaceId: auth.workspace.id,
        packs: topupPacks,
        idempotencyKey: devKey,
      });
      return NextResponse.json({
        mode: "sandbox",
        applied: true,
        grantedSeconds: res.grantedSeconds,
      });
    }

    const res = await applySubscriptionUpgrade({
      workspaceId: auth.workspace.id,
      tierId: tierId!,
      interval,
      idempotencyKey: devKey,
    });
    return NextResponse.json({
      mode: "sandbox",
      applied: true,
      grantedSeconds: res.grantedSeconds,
    });
  }

  // Real Stripe Checkout Session
  const [existingSub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, auth.workspace.id))
    .limit(1);

  if (kind === "topup") {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer: existingSub?.stripeCustomerId ?? undefined,
      customer_email: existingSub?.stripeCustomerId ? undefined : auth.user.email,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: TOPUP_PACK_PRICE_USD * 100,
            product_data: {
              name: `Clipper AI Top-Up Pack (${TOPUP_PACK_MINUTES} processing mins)`,
              description: "One-time processing minutes that never expire.",
            },
          },
          quantity: topupPacks,
        },
      ],
      metadata: {
        kind: "topup",
        workspaceId: auth.workspace.id,
        packs: String(topupPacks),
      },
      success_url: `${appUrl}/dashboard/billing?checkout=success`,
      cancel_url: `${appUrl}/dashboard/billing?checkout=canceled`,
    });
    return NextResponse.json({ mode: "stripe", url: session.url });
  }

  const tier = getTierById(tierId!);
  const unitAmountCents =
    interval === "annual"
      ? tier.annualMonthlyPriceUsd * 12 * 100
      : tier.monthlyPriceUsd * 100;

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: existingSub?.stripeCustomerId ?? undefined,
    customer_email: existingSub?.stripeCustomerId ? undefined : auth.user.email,
    line_items: [
      {
        price_data: {
          currency: "usd",
          unit_amount: unitAmountCents,
          recurring: { interval: interval === "annual" ? "year" : "month" },
          product_data: {
            name: `Clipper AI ${tier.name} (${interval})`,
            description: `${tier.monthlyMinutes} source minutes/month · ${tier.maxResolution} exports`,
          },
        },
        quantity: 1,
      },
    ],
    metadata: {
      kind: "subscription",
      workspaceId: auth.workspace.id,
      tierId: tier.id,
      interval,
    },
    subscription_data: {
      metadata: {
        workspaceId: auth.workspace.id,
        tierId: tier.id,
        interval,
      },
    },
    success_url: `${appUrl}/dashboard/billing?checkout=success`,
    cancel_url: `${appUrl}/dashboard/billing?checkout=canceled`,
  });

  return NextResponse.json({ mode: "stripe", url: session.url });
}
