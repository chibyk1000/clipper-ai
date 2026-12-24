import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, subscriptions } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getStripeClient } from "@/lib/billing";

export async function POST() {
  const auth = await getAuthContext();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const stripe = getStripeClient();
  if (!stripe) {
    return NextResponse.json(
      { error: "Stripe is running in local sandbox mode. Add STRIPE_SECRET_KEY in .env to enable the live Customer Portal." },
      { status: 400 }
    );
  }

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, auth.workspace.id))
    .limit(1);

  if (!sub?.stripeCustomerId) {
    return NextResponse.json({ error: "No active Stripe customer found for this workspace." }, { status: 404 });
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const portal = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: `${appUrl}/dashboard/billing`,
  });

  return NextResponse.json({ url: portal.url });
}
