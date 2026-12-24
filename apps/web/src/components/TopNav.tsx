"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, ShieldCheck } from "lucide-react";
import { formatSecondsAsMinutes } from "@clipper/shared";

interface TopNavProps {
  userName: string;
  workspaceName: string;
  planTier: string;
  creditBalanceSeconds: number;
  isAdmin?: boolean;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Create" },
  { href: "/dashboard/ai-studio", label: "AI Studio" },
  { href: "/dashboard/faceless", label: "Faceless" },
  { href: "/dashboard/memes", label: "Memes" },
  { href: "/dashboard/publish", label: "Publish" },
  { href: "/dashboard/brand-kits", label: "Brand kit" },
  { href: "/dashboard/team", label: "Team" },
  { href: "/dashboard/analytics", label: "Analytics" },
  { href: "/dashboard/billing", label: "Credits" },
];

export function TopNav({
  userName,
  creditBalanceSeconds,
  isAdmin = false,
}: TopNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const navRef = useRef<HTMLElement | null>(null);
  const [pill, setPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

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

  useEffect(() => {
    const updatePill = () => {
      const nav = navRef.current;
      if (!nav) return;
      const activeEl = nav.querySelector<HTMLElement>('[data-active="true"]');
      if (!activeEl) return;
      setPill({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
        ready: true,
      });
    };
    updatePill();
    window.addEventListener("resize", updatePill);
    return () => window.removeEventListener("resize", updatePill);
  }, [pathname]);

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

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--line)] bg-[#09090b]/80 backdrop-blur-md">
      <div className="mx-auto flex min-h-[60px] max-w-[1260px] flex-wrap items-center gap-3 px-6 py-2">
        {/* ClipMint-style rotating geometric square logo */}
        <Link
          href="/dashboard"
          className="group flex items-center gap-2.5 font-display text-[18px] font-semibold tracking-tight text-white"
        >
          <span className="grid h-[22px] w-[22px] place-items-center rounded-[6px] bg-white transition-transform duration-500 ease-[cubic-bezier(.2,.8,.2,1)] group-hover:rotate-90">
            <span className="h-[8px] w-[8px] rounded-[2px] bg-[#53FC18]" />
          </span>
          <span>clipperai</span>
        </Link>

        {/* Horizontal sliding-pill nav (ClipMint mainnav pattern) */}
        <nav
          ref={navRef}
          aria-label="Studio sections"
          className="no-scrollbar relative ml-0 flex flex-1 items-center gap-0.5 overflow-x-auto lg:ml-6 lg:flex-initial"
        >
          {pill.ready && (
            <span
              style={{ left: pill.left, width: pill.width }}
              className="pointer-events-none absolute top-1/2 h-9 -translate-y-1/2 rounded-full bg-white/[0.08] transition-all duration-300 ease-[cubic-bezier(.2,.8,.2,1)]"
            />
          )}
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                data-active={active ? "true" : "false"}
                className={`relative z-10 flex h-9 items-center whitespace-nowrap rounded-full px-3 text-[13.5px] transition-colors ${
                  active ? "font-semibold text-white" : "text-[var(--soft)] hover:text-white"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right live credits badge + optional Admin link + user logout */}
        <div className="ml-auto flex items-center gap-2.5">
          {isAdmin && (
            <Link
              href="/admin"
              className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                pathname.startsWith("/admin")
                  ? "border-[#53FC18] bg-[#53FC18]/15 text-[#53FC18]"
                  : "border-[#53FC18]/40 bg-[#53FC18]/10 text-[#53FC18] hover:bg-[#53FC18]/20"
              }`}
              title="Super Admin Console"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Admin</span>
            </Link>
          )}

          <Link
            href="/dashboard/billing"
            className="flex h-9 items-center gap-2 rounded-full px-2.5 text-[13px] text-[var(--soft)] transition hover:text-white"
            title={`${userName} · Credits remaining`}
          >
            <span className="cm-status-dot" />
            <span className="font-medium tabular-nums text-zinc-200">
              {formatSecondsAsMinutes(creditBalanceSeconds)} left
            </span>
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            title={`Sign out (${userName})`}
            className="cm-pill h-9 px-3.5 text-xs text-zinc-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
