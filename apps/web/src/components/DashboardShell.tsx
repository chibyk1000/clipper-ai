"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Megaphone,
  Sparkles,
  Clapperboard,
  Laugh,
  CalendarClock,
  Palette,
  BarChart3,
  Users,
  CreditCard,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Plus,
  ChevronRight,
} from "lucide-react";
import { formatSecondsAsMinutes } from "@clipper/shared";

export interface DashboardShellProps {
  userName: string;
  userEmail?: string;
  workspaceName: string;
  planTier: string;
  creditBalanceSeconds: number;
  isAdmin?: boolean;
  children: React.ReactNode;
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const BASE_NAV_GROUPS: NavGroup[] = [
  {
    title: "Studio",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/dashboard/campaigns", label: "Campaigns", icon: Megaphone, badge: "AI" },
      { href: "/dashboard/ai-studio", label: "AI Studio", icon: Sparkles, badge: "OS" },
      { href: "/dashboard/faceless", label: "Faceless Shorts", icon: Clapperboard },
      { href: "/dashboard/memes", label: "Meme Library", icon: Laugh },
    ],
  },
  {
    title: "Distribution",
    items: [
      { href: "/dashboard/publish", label: "Publish & Queue", icon: CalendarClock },
      { href: "/dashboard/brand-kits", label: "Brand Kits", icon: Palette },
      { href: "/dashboard/analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    title: "Workspace",
    items: [
      { href: "/dashboard/team", label: "Team", icon: Users },
      { href: "/dashboard/billing", label: "Credits & Plan", icon: CreditCard },
    ],
  },
];

function getPageTitle(pathname: string): string {
  if (pathname === "/dashboard") return "Dashboard";
  if (pathname.startsWith("/dashboard/projects")) return "Project Clips";
  if (pathname.startsWith("/dashboard/studio")) return "Clip Studio Editor";
  if (pathname === "/dashboard/campaigns") return "Campaigns";
  if (pathname.startsWith("/dashboard/campaigns/")) return "Campaign Workspace";
  if (pathname.startsWith("/dashboard/ai-studio")) return "AI Video & Image Studio";
  if (pathname.startsWith("/dashboard/faceless")) return "Faceless Shorts";
  if (pathname.startsWith("/dashboard/memes")) return "Meme Library";
  if (pathname.startsWith("/dashboard/publish")) return "Publish & Schedule";
  if (pathname.startsWith("/dashboard/brand-kits")) return "Brand Kits";
  if (pathname.startsWith("/dashboard/analytics")) return "Analytics";
  if (pathname.startsWith("/dashboard/team")) return "Team Members";
  if (pathname.startsWith("/dashboard/billing")) return "Credits & Plan";
  if (pathname.startsWith("/admin")) return "Super Admin Console";
  return "Studio";
}

export function DashboardShell({
  userName,
  userEmail,
  workspaceName,
  planTier,
  creditBalanceSeconds,
  isAdmin = false,
  children,
}: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Global lightweight pointer spotlight tracker for .cm-spot cards
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(".cm-spot, .cm-zone");
      if (!target) return;
      const r = target.getBoundingClientRect();
      target.style.setProperty("--mx", `${e.clientX - r.left}px`);
      target.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  // Close mobile drawer on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const navGroups = useMemo(() => {
    if (!isAdmin) return BASE_NAV_GROUPS;
    return [
      ...BASE_NAV_GROUPS,
      {
        title: "Platform",
        items: [{ href: "/admin", label: "Super Admin", icon: ShieldCheck, badge: "ROOT" }],
      },
    ];
  }, [isAdmin]);

  function isActive(href: string): boolean {
    if (href === "/dashboard") {
      return (
        pathname === "/dashboard" ||
        pathname.startsWith("/dashboard/projects") ||
        pathname.startsWith("/dashboard/studio")
      );
    }
    return pathname.startsWith(href);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  const pageTitle = getPageTitle(pathname);
  const initials = (userName || "U")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const planCapSeconds =
    planTier === "agency"
      ? 60 * 2400
      : planTier === "streamer_pro"
        ? 60 * 750
        : planTier === "starter"
          ? 60 * 240
          : 60 * 60;
  const creditPct = Math.min(100, Math.max(4, Math.round((creditBalanceSeconds / planCapSeconds) * 100)));

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0c0c0f]">
      {/* Brand Header */}
      <div className="flex h-14 items-center justify-between border-b border-[var(--line)] px-4">
        <Link
          href="/dashboard"
          className="group flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-tight text-white"
        >
          <span className="grid h-[22px] w-[22px] place-items-center rounded-[6px] bg-white transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)] group-hover:rotate-90">
            <span className="h-[8px] w-[8px] rounded-[2px] bg-[#53FC18]" />
          </span>
          <span>clipperai</span>
        </Link>

        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 hover:text-white lg:hidden"
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Workspace Switcher Pill */}
      <div className="border-b border-[var(--line)] px-3 py-3">
        <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{workspaceName}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] capitalize text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-[#53FC18]" />
              <span>{planTier.replace("_", " ")} plan</span>
            </div>
          </div>
          <Link
            href="/dashboard/billing"
            className="rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-300 hover:border-[#53FC18]/50 hover:text-[#53FC18]"
          >
            Beta
          </Link>
        </div>
      </div>

      {/* Navigation Groups */}
      <nav aria-label="Dashboard navigation" className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {navGroups.map((group) => (
          <div key={group.title}>
            <div className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-500">
              {group.title}
            </div>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-[13.5px] transition ${
                      active
                        ? "bg-[#53FC18]/12 font-semibold text-white shadow-[inset_2px_0_0_#53FC18]"
                        : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100"
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          active ? "text-[#53FC18]" : "text-zinc-500 group-hover:text-zinc-300"
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    {item.badge && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold tracking-wider ${
                          item.badge === "ROOT"
                            ? "bg-[#53FC18]/15 text-[#53FC18]"
                            : "bg-violet-500/15 text-violet-300"
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Bottom Credits Widget */}
      <div className="border-t border-[var(--line)] p-3 space-y-3">
        <Link
          href="/dashboard/billing"
          className="block rounded-xl border border-white/[0.06] bg-white/[0.025] p-3 transition hover:border-[#53FC18]/40"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Processing credits</span>
            <span className="font-semibold tabular-nums text-white">
              {formatSecondsAsMinutes(creditBalanceSeconds)}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#53FC18] to-violet-500"
              style={{ width: `${creditPct}%` }}
            />
          </div>
        </Link>

        {/* User Profile Row */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#53FC18]/40 bg-[#53FC18]/10 text-xs font-bold text-[#53FC18]">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-white">{userName}</div>
              {userEmail && <div className="truncate text-[11px] text-zinc-500">{userEmail}</div>}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/5 hover:text-rose-400"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      {/* Desktop Fixed Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[252px] border-r border-[var(--line)] lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[264px] border-r border-[var(--line)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Right Column */}
      <div className="flex min-h-screen flex-col lg:pl-[252px]">
        {/* Sticky Top Utility Bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-[var(--line)] bg-[#09090b]/85 px-4 backdrop-blur-md lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[var(--line)] p-1.5 text-zinc-300 hover:bg-white/5 lg:hidden"
              aria-label="Open sidebar"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-1.5 text-xs text-zinc-500">
              <span className="hidden sm:inline">{workspaceName}</span>
              <ChevronRight className="hidden h-3.5 w-3.5 sm:inline" />
              <span className="font-semibold text-white text-sm">{pageTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {isAdmin && !pathname.startsWith("/admin") && (
              <Link
                href="/admin"
                className="hidden items-center gap-1.5 rounded-lg border border-[#53FC18]/35 bg-[#53FC18]/10 px-2.5 py-1.5 text-xs font-semibold text-[#53FC18] transition hover:bg-[#53FC18]/20 sm:inline-flex"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin
              </Link>
            )}

            <Link
              href="/dashboard/ai-studio"
              className="hidden items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/50 hover:text-white sm:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              AI Studio
            </Link>

            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#53FC18] px-3 py-1.5 text-xs font-bold text-zinc-950 transition hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              New Clip
            </Link>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
