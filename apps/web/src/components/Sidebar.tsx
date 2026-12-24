"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Scissors,
  Film,
  Radio,
  Sparkles,
  Clapperboard,
  SmilePlus,
  Send,
  Palette,
  Users,
  BarChart3,
  CreditCard,
  LogOut,
  Zap,
} from "lucide-react";
import { formatSecondsAsMinutes } from "@clipper/shared";

interface SidebarProps {
  userName: string;
  workspaceName: string;
  planTier: string;
  creditBalanceSeconds: number;
}

export function Sidebar({
  userName,
  workspaceName,
  planTier,
  creditBalanceSeconds,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const navItems = [
    { href: "/dashboard", label: "Clips & Projects", icon: Film },
    { href: "/dashboard/ai-studio", label: "AI Video & Image", icon: Sparkles },
    { href: "/dashboard/faceless", label: "Faceless Shorts", icon: Clapperboard },
    { href: "/dashboard/live", label: "Live Channels", icon: Radio },
    { href: "/dashboard/memes", label: "Meme Library", icon: SmilePlus },
    { href: "/dashboard/publish", label: "Social Publisher", icon: Send },
    { href: "/dashboard/brand-kits", label: "Brand Kits", icon: Palette },
    { href: "/dashboard/team", label: "Team", icon: Users },
    { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
    { href: "/dashboard/billing", label: "Credits & Plans", icon: CreditCard },
  ];

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const pct = Math.min(100, Math.round((creditBalanceSeconds / 3600) * 100));

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-zinc-800/80 bg-zinc-950">
      <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-5 py-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#53FC18] text-zinc-950">
          <Scissors className="h-4 w-4 stroke-[2.5]" />
        </span>
        <div>
          <div className="text-sm font-bold tracking-tight text-white">
            Clipper<span className="text-[#53FC18]">AI</span>
          </div>
          <div className="max-w-[155px] truncate text-[11px] text-zinc-400">
            {workspaceName}
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 p-3">
        {navItems.map((item) => {
          const active =
            item.href === "/dashboard"
              ? pathname === "/dashboard" || pathname.startsWith("/dashboard/projects")
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                active
                  ? "bg-zinc-900 text-[#53FC18] shadow-inner"
                  : "text-zinc-400 hover:bg-zinc-900/50 hover:text-zinc-100"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* Credit Balance Card */}
      <div className="m-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3.5">
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-1 font-semibold text-zinc-200">
            <Zap className="h-3.5 w-3.5 text-[#53FC18]" /> Credits Left
          </span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
            {planTier}
          </span>
        </div>
        <div className="mt-2 text-lg font-bold text-white">
          {formatSecondsAsMinutes(creditBalanceSeconds)}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-[#53FC18]" style={{ width: `${pct}%` }} />
        </div>
        <Link
          href="/dashboard/billing"
          className="mt-3 block rounded-lg bg-zinc-800 py-1.5 text-center text-xs font-semibold text-zinc-200 transition hover:bg-zinc-700"
        >
          Upgrade / Top Up
        </Link>
      </div>

      {/* User footer */}
      <div className="flex items-center justify-between border-t border-zinc-800/80 px-4 py-3">
        <div className="truncate text-xs text-zinc-400">{userName}</div>
        <button
          onClick={handleLogout}
          title="Sign out"
          className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
