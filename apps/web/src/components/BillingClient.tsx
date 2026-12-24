"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Zap, Loader2, ExternalLink, PlusCircle, Sparkles } from "lucide-react";
import {
  PRICING_TIERS,
  TOPUP_PACK_MINUTES,
  TOPUP_PACK_PRICE_USD,
  formatSecondsAsMinutes,
} from "@clipper/shared";

interface BillingClientProps {
  currentTier: string;
  creditBalanceSeconds: number;
  billingMode: "stripe" | "beta" | "sandbox";
  hasStripeCustomer: boolean;
  subscriptionStatus?: string | null;
  billingInterval?: string | null;
  ledger: Array<{
    id: string;
    type: string;
    deltaSeconds: number;
    note: string | null;
    createdAt: string;
  }>;
}

export function BillingClient({
  currentTier,
  creditBalanceSeconds,
  billingMode,
  hasStripeCustomer,
  subscriptionStatus,
  billingInterval,
  ledger,
}: BillingClientProps) {
  const router = useRouter();
  const [interval, setInterval] = useState<"monthly" | "annual">("annual");
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleCheckout(
    kind: "subscription" | "topup",
    tierId?: "creator" | "streamer_pro" | "agency"
  ) {
    const key = kind === "topup" ? "topup" : tierId ?? "sub";
    setLoadingKey(key);
    setNotice(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          tierId,
          interval,
          topupPacks: 1,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Checkout failed.");
        return;
      }
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.applied) {
        setNotice(
          `Sandbox billing applied: +${formatSecondsAsMinutes(data.grantedSeconds)} added to your workspace!`
        );
        router.refresh();
      }
    } finally {
      setLoadingKey(null);
    }
  }

  async function handlePortal() {
    setLoadingKey("portal");
    setNotice(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setNotice(data.error ?? "Could not open Stripe portal.");
        return;
      }
      if (data.url) window.location.href = data.url;
    } finally {
      setLoadingKey(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Credits &amp; Plans</h1>
          <p className="mt-1 text-sm text-zinc-400">
            1 credit = 1 source minute. Paid plans unlock clean 1080p/4K exports with zero watermark and priority AI workers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasStripeCustomer && (
            <button
              type="button"
              onClick={handlePortal}
              disabled={loadingKey === "portal"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2.5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              {loadingKey === "portal" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" />
              )}
              Manage Billing Portal
            </button>
          )}
          <div className="rounded-2xl border border-[#53FC18]/30 bg-[#53FC18]/10 px-5 py-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#53FC18]">
              <Zap className="h-3.5 w-3.5" /> Available Balance
            </div>
            <div className="mt-0.5 text-2xl font-extrabold text-white">
              {formatSecondsAsMinutes(creditBalanceSeconds)}
            </div>
          </div>
        </div>
      </div>

      {billingMode === "beta" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#53FC18]/30 bg-[#53FC18]/10 px-4 py-3 text-xs text-zinc-200">
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#53FC18] shrink-0" />
            <strong>Free Beta Access:</strong> Every new workspace includes 60 free processing minutes to try AI clipping, memes, and video generation. Paid plans and top-up packs are opening soon.
          </span>
        </div>
      )}

      {billingMode === "sandbox" && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 text-xs text-violet-200">
          <span className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-300 shrink-0" />
            <strong>Local Dev Sandbox Billing Active:</strong> Upgrades and top-ups apply immediately on localhost. In production without a gateway, billing automatically switches to Free Beta mode.
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-[#53FC18]/40 bg-[#53FC18]/10 px-4 py-3 text-xs font-medium text-[#53FC18]">
          {notice}
        </div>
      )}

      {/* Interval Switcher + Top-Up Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => setInterval("monthly")}
            className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              interval === "monthly" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setInterval("annual")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              interval === "annual" ? "bg-[#53FC18] text-zinc-950" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Annual <span className="text-[10px] font-extrabold">SAVE ~38%</span>
          </button>
        </div>

        {billingMode !== "beta" && (
          <button
            type="button"
            onClick={() => handleCheckout("topup")}
            disabled={loadingKey === "topup"}
            className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-bold text-white transition hover:border-[#53FC18]/60 hover:bg-zinc-800 disabled:opacity-50"
          >
            {loadingKey === "topup" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <PlusCircle className="h-4 w-4 text-[#53FC18]" />
            )}
            Buy Top-Up Pack: +{TOPUP_PACK_MINUTES} mins (${TOPUP_PACK_PRICE_USD})
          </button>
        )}
      </div>

      {/* Pricing Tiers */}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {PRICING_TIERS.map((tier) => {
          const isCurrent = currentTier === tier.id;
          const displayPrice =
            interval === "annual" && tier.annualMonthlyPriceUsd > 0
              ? tier.annualMonthlyPriceUsd
              : tier.monthlyPriceUsd;
          const isPaid = tier.id !== "free";

          return (
            <div
              key={tier.id}
              className={`flex flex-col rounded-2xl border p-5 ${
                isCurrent
                  ? "border-[#53FC18] bg-zinc-900 shadow-lg shadow-[#53FC18]/10"
                  : tier.id === "streamer_pro"
                  ? "border-violet-500/40 bg-zinc-900/60"
                  : "border-zinc-800 bg-zinc-900/40"
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-white">{tier.name}</h3>
                {isCurrent ? (
                  <span className="rounded-full bg-[#53FC18]/20 px-2 py-0.5 text-[10px] font-bold text-[#53FC18]">
                    Active{billingInterval ? ` · ${billingInterval}` : ""}
                  </span>
                ) : (
                  tier.id === "streamer_pro" && (
                    <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[10px] font-bold text-violet-300">
                      Best Value
                    </span>
                  )
                )}
              </div>

              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold text-white">${displayPrice}</span>
                <span className="text-xs text-zinc-400">/mo</span>
              </div>
              {interval === "annual" && tier.annualMonthlyPriceUsd > 0 && (
                <div className="mt-0.5 text-[11px] text-emerald-400">
                  Billed ${tier.annualMonthlyPriceUsd * 12}/year
                </div>
              )}

              <ul className="mt-4 flex-1 space-y-2 text-xs text-zinc-300">
                {tier.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#53FC18]" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>

              {isPaid ? (
                billingMode === "beta" ? (
                  <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 text-center text-xs font-semibold text-zinc-400">
                    {isCurrent ? "Current Plan" : "Coming Soon"}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      handleCheckout("subscription", tier.id as "creator" | "streamer_pro" | "agency")
                    }
                    disabled={loadingKey === tier.id}
                    className={`mt-5 flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition disabled:opacity-50 ${
                      isCurrent
                        ? "border border-[#53FC18]/40 bg-[#53FC18]/10 text-[#53FC18] hover:bg-[#53FC18]/20"
                        : "bg-[#53FC18] text-zinc-950 hover:brightness-110"
                    }`}
                  >
                    {loadingKey === tier.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {isCurrent ? `Renew / Add ${tier.monthlyMinutes}m` : `Upgrade to ${tier.name}`}
                  </button>
                )
              ) : (
                <div className="mt-5 rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 text-center text-xs font-semibold text-zinc-400">
                  {isCurrent ? "Current Plan" : "Free Starter Tier"}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Credit Ledger Table */}
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white">Credit Ledger History</h2>
          {subscriptionStatus && (
            <span className="text-xs text-zinc-400">
              Subscription status: <strong className="text-zinc-200">{subscriptionStatus}</strong>
            </span>
          )}
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 text-zinc-400">
              <tr>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4">Delta</th>
                <th className="py-2 pr-4">Note</th>
                <th className="py-2">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/60">
              {ledger.map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 pr-4 font-semibold uppercase text-zinc-200">{row.type}</td>
                  <td
                    className={`py-2.5 pr-4 font-bold ${
                      row.deltaSeconds >= 0 ? "text-[#53FC18]" : "text-amber-400"
                    }`}
                  >
                    {row.deltaSeconds >= 0 ? "+" : "-"}
                    {formatSecondsAsMinutes(Math.abs(row.deltaSeconds))}
                  </td>
                  <td className="py-2.5 pr-4 text-zinc-400">{row.note}</td>
                  <td className="py-2.5 text-zinc-500">
                    {new Date(row.createdAt).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
