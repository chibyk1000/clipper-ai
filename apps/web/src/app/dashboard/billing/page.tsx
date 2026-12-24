import { desc, eq } from "drizzle-orm";
import { db, creditLedger, subscriptions } from "@clipper/db";
import { getAuthContext } from "@/lib/auth";
import { getStripeClient } from "@/lib/billing";
import { BillingClient } from "@/components/BillingClient";

export default async function BillingPage() {
  const auth = await getAuthContext();
  if (!auth) return null;

  const [sub] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.workspaceId, auth.workspace.id))
    .limit(1);

  const ledger = await db
    .select()
    .from(creditLedger)
    .where(eq(creditLedger.workspaceId, auth.workspace.id))
    .orderBy(desc(creditLedger.createdAt))
    .limit(30);

  const hasStripe = Boolean(getStripeClient());
  const billingMode = (
    process.env.BILLING_MODE?.trim().toLowerCase() ||
    (hasStripe ? "stripe" : process.env.NODE_ENV === "production" ? "beta" : "sandbox")
  ) as "stripe" | "beta" | "sandbox";

  return (
    <BillingClient
      currentTier={auth.workspace.planTier}
      creditBalanceSeconds={auth.workspace.creditBalanceSeconds}
      billingMode={billingMode}
      hasStripeCustomer={Boolean(sub?.stripeCustomerId)}
      subscriptionStatus={sub?.status ?? null}
      billingInterval={sub?.billingInterval ?? null}
      ledger={ledger.map((r) => ({
        id: r.id,
        type: r.type,
        deltaSeconds: r.deltaSeconds,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      }))}
    />
  );
}
