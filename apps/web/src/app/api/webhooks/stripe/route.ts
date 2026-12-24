import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import type Stripe from "stripe";
import { db, subscriptions } from "@clipper/db";
import {
  applySubscriptionUpgrade,
  applyTopupCredits,
  cancelWorkspaceSubscription,
  getStripeClient,
} from "@/lib/billing";

export async function POST(req: Request) {
  const stripe = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !webhookSecret) {
    return NextResponse.json({ error: "Stripe webhooks are not configured" }, { status: 400 });
  }

  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, sig, webhookSecret);
  } catch (err) {
    console.error("[stripe webhook] signature verification failed:", err);
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const meta = session.metadata ?? {};
        const workspaceId = meta.workspaceId;
        if (!workspaceId) break;

        if (meta.kind === "topup") {
          await applyTopupCredits({
            workspaceId,
            packs: Math.max(1, Number(meta.packs ?? 1)),
            idempotencyKey: `stripe:${event.id}`,
          });
        } else if (meta.kind === "subscription" && meta.tierId) {
          await applySubscriptionUpgrade({
            workspaceId,
            tierId: meta.tierId as "creator" | "streamer_pro" | "agency",
            interval: (meta.interval as "monthly" | "annual") ?? "monthly",
            stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
            stripeSubscriptionId: typeof session.subscription === "string" ? session.subscription : null,
            idempotencyKey: `stripe:${event.id}`,
          });
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const subId = typeof invoice.subscription === "string" ? invoice.subscription : null;
        if (!subId || invoice.billing_reason === "subscription_create") break;

        const [sub] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.stripeSubscriptionId, subId))
          .limit(1);

        if (sub && sub.planTier !== "free") {
          await applySubscriptionUpgrade({
            workspaceId: sub.workspaceId,
            tierId: sub.planTier as "creator" | "streamer_pro" | "agency",
            interval: sub.billingInterval as "monthly" | "annual",
            stripeCustomerId: sub.stripeCustomerId,
            stripeSubscriptionId: subId,
            idempotencyKey: `stripe:invoice:${invoice.id}`,
          });
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subObj = event.data.object as Stripe.Subscription;
        const [sub] = await db
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.stripeSubscriptionId, subObj.id))
          .limit(1);
        if (sub) {
          await cancelWorkspaceSubscription(sub.workspaceId);
        }
        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    console.error("[stripe webhook] handler error:", err);
    return NextResponse.json({ error: "Webhook handler error" }, { status: 500 });
  }
}
