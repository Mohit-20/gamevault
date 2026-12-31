"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  BarChart3,
  Bell,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Pause,
  Play,
  Settings,
  Sparkles,
  Square,
  Sun,
  Timer,
  Trophy,
  Users,
  X,
} from "lucide-react";
import { cn, formatTimer } from "@/lib/utils";
import { useGameVault } from "@/components/providers/gamevault-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/library", label: "My Library", icon: Library },
  { href: "/achievements", label: "Achievements", icon: Trophy },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/sessions", label: "Sessions", icon: Timer },
  { href: "/backlog", label: "Backlog", icon: Bookmark },
  { href: "/social", label: "Friends", icon: Users },
  { href: "/wrapped", label: "Wrapped", icon: Sparkles },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = [
  { href: "/", label: "Home", icon: LayoutDashboard },
  { href: "/library", label: "Library", icon: Library },
  { href: "/analytics", label: "Stats", icon: BarChart3 },
  { href: "/sessions", label: "Sessions", icon: Timer },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const notifContainerRef = React.useRef<HTMLDivElement>(null);
  const notifTriggerRef = React.useRef<HTMLButtonElement>(null);
  const mobileMenuTriggerRef = React.useRef<HTMLButtonElement>(null);
  const mobileDrawerCloseRef = React.useRef<HTMLButtonElement>(null);
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  const {
    data,
    activeSession,
    elapsedSeconds,
    pauseSession,
    resumeSession,
    stopAndSaveSession,
    refresh,
  } = useGameVault();

  const handleLogout = React.useCallback(async () => {
    const hasSupabase = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    if (hasSupabase) {
      try {
        const supabase = createSupabaseBrowserClient();
        await supabase.auth.signOut();
      } catch {
        // Ignore sign-out errors; redirect regardless.
      }
    }
    window.location.href = "/auth/login";
  }, []);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  React.useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!notifContainerRef.current?.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setNotifOpen(false);
        notifTriggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [notifOpen]);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const frame = window.requestAnimationFrame(() => {
      mobileDrawerCloseRef.current?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  // Auth pages get a clean distraction-free layout
  if (pathname.startsWith("/auth")) {
    return <main className="min-h-screen">{children}</main>;
  }

  const unreadCount =
    data?.notifications.filter((n) => !n.isRead).length ?? 0;

  const activeGameTitle = activeSession
    ? data?.games.find((g) => g.id === activeSession.gameId)?.title ?? "Active Game"
    : null;

  const cycleTheme = () => {
    const next =
      theme === "light" ? "dark" : theme === "dark" ? "system" : "light";
    setTheme(next);
    void fetch("/api/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferences: { theme: next } }),
    });
  };

  const markNotificationsRead = async () => {
    setNotifOpen((prev) => !prev);
    if (unreadCount > 0) {
      await fetch("/api/notifications/read", { method: "POST" });
      await refresh();
    }
  };

  return (
    <div className="gv-shell flex min-h-screen bg-[var(--bg)]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "gv-sidebar hidden md:flex sticky top-0 h-screen flex-col border-r border-[var(--border)] bg-[var(--surface)] transition-[width] duration-200 shrink-0 z-30",
          collapsed ? "w-[74px]" : "w-[226px]"
        )}
      >
        {/* Brand */}
        <div className="flex h-16 items-center justify-between px-4 border-b border-[var(--border)]/70">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--text)] text-[var(--bg)] shadow-xs">
              <Gamepad2 className="h-5 w-5" />
            </div>
            {!collapsed && (
              <div className="leading-none">
                <span className="block text-[15px] font-extrabold tracking-tight text-[var(--text)]">
                  GameVault
                </span>
                <span className="block text-[10px] font-medium text-[var(--text-muted)] tracking-wider uppercase mt-0.5">
                  Track · Play · Compete
                </span>
              </div>
            )}
          </Link>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={collapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-[var(--surface-subtle)] text-[var(--text)] font-semibold shadow-2xs"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]/70 hover:text-[var(--text)]"
                )}
              >
                <Icon
                  className={cn(
                    "h-[18px] w-[18px] shrink-0",
                    active ? "text-[var(--text)]" : "text-[var(--text-muted)]"
                  )}
                />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Connected platform status — existing account data only */}
        {!collapsed && data?.connectedAccounts && (
          <div className="gv-sidebar-platforms mx-3 mb-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/65 p-3">
            <p className="mb-2 px-1 text-[9px] font-extrabold uppercase tracking-[.14em] text-[var(--text-muted)]">Connected accounts</p>
            {(["psn", "xbox"] as const).map((slug) => {
              const account = data.connectedAccounts.find((item) => item.platformSlug === slug);
              const label = slug === "psn" ? "PlayStation" : "Xbox";
              return (
                <div key={slug} className="flex items-center gap-2.5 rounded-lg px-1 py-2">
                  <span className={cn("h-2 w-2 rounded-full", account?.status === "connected" ? "bg-emerald-500" : "bg-[var(--text-muted)]/50")} />
                  <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[var(--text-secondary)]">{label}</span>
                  <span className={cn("text-[9px] font-bold", account?.status === "connected" ? "text-emerald-600 dark:text-emerald-400" : "text-[var(--text-muted)]")}>{account?.status === "connected" ? "Connected" : "Offline"}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Bottom Collapse Toggle + Profile */}
        <div className="border-t border-[var(--border)]/70 p-3 space-y-2">
          {data && !collapsed && (
            <Link
              href="/settings"
              className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-[var(--surface-subtle)] transition"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
                {data.profile.displayName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[var(--text)]">
                  {data.profile.displayName}
                </p>
                <p className="truncate text-[11px] text-[var(--text-muted)]">
                  @{data.profile.username}
                </p>
              </div>
            </Link>
          )}
          <button
            onClick={() => void handleLogout()}
            aria-label="Sign out"
            title="Sign out"
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/30 dark:hover:text-red-400 transition cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            {!collapsed && <span>Sign out</span>}
          </button>
          <button
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-xs font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] transition cursor-pointer"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronLeft className="h-4 w-4" />
                <span>Collapse</span>
              </>
            )}
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="gv-topbar sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg)]/85 px-4 sm:px-6 lg:px-8 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" className="flex md:hidden items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--text)] text-[var(--bg)]">
                <Gamepad2 className="h-4 w-4" />
              </div>
              <span className="text-sm font-extrabold tracking-tight">GameVault</span>
            </Link>

            {data?.meta.mode === "local-demo" && (
              <Link
                href="/settings"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-amber-300/70 bg-amber-50/90 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300 hover:opacity-90 transition"
                title="Local JSON persistence is active. Add Supabase credentials in .env.local for cloud multi-user sync."
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                Local Demo Mode
              </Link>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Active timer pill in header */}
            {activeSession && (
              <Link
                href="/sessions"
                className="hidden sm:inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
              >
                <span
                  className={cn(
                    "h-2 w-2 rounded-full bg-emerald-500",
                    activeSession.state === "active" && "animate-pulse"
                  )}
                />
                <span className="max-w-[120px] truncate">{activeGameTitle}</span>
                <span className="font-mono tabular-nums">
                  {formatTimer(elapsedSeconds)}
                </span>
              </Link>
            )}

            {/* Theme cycle button */}
            <button
              onClick={cycleTheme}
              aria-label="Toggle theme"
              title={
                mounted
                  ? `Theme: ${theme ?? "light"} (click to switch)`
                  : "Switch theme"
              }
              className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
            >
              {!mounted ? (
                <Sun className="h-4 w-4" />
              ) : theme === "dark" ? (
                <Moon className="h-4 w-4" />
              ) : theme === "system" ? (
                <Monitor className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>

            {/* Notifications */}
            <div ref={notifContainerRef} className="relative">
              <button
                ref={notifTriggerRef}
                type="button"
                onClick={markNotificationsRead}
                aria-label="Notifications"
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
                className="relative inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--danger)]" aria-hidden="true" />
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  className="gv-card bg-[var(--surface-elevated)] absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] p-3 shadow-xl z-40"
                >
                  <div className="flex items-center justify-between px-1 pb-2 border-b border-[var(--border)]">
                    <span className="text-xs font-semibold">Notifications</span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {data?.notifications.length ?? 0} total
                    </span>
                  </div>
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                    {data?.notifications.length ? (
                      data.notifications.map((n) => (
                        <div
                          key={n.id}
                          className="rounded-lg bg-[var(--surface-subtle)] p-2.5 text-xs"
                        >
                          <p className="font-semibold text-[var(--text)]">{n.title}</p>
                          <p className="mt-0.5 text-[var(--text-secondary)]">{n.message}</p>
                        </div>
                      ))
                    ) : (
                      <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                        All caught up.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="gv-main-content flex-1 px-4 py-6 sm:px-6 lg:px-8 pb-28 md:pb-12 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Floating Persistent Session Bar */}
      {activeSession && pathname !== "/sessions" && (
        <div className="fixed bottom-16 left-3 right-3 z-40 md:bottom-5 md:left-auto md:right-6 md:w-[360px]">
          <div className="gv-card flex items-center justify-between gap-3 px-4 py-3 shadow-xl border-emerald-300/70 dark:border-emerald-800/70">
            <Link href="/sessions" className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full bg-emerald-500",
                    activeSession.state === "active" && "animate-pulse"
                  )}
                />
                {activeSession.state === "active" ? "Session live" : "Session paused"}
              </div>
              <p className="truncate text-sm font-semibold text-[var(--text)]">
                {activeGameTitle}
              </p>
              <p className="font-mono text-xs font-semibold tabular-nums text-[var(--text-secondary)]">
                {formatTimer(elapsedSeconds)}
              </p>
            </Link>
            <div className="flex items-center gap-1.5">
              {activeSession.state === "active" ? (
                <button
                  onClick={pauseSession}
                  aria-label="Pause session"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface-subtle)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <Pause className="h-4 w-4" />
                </button>
              ) : (
                <button
                  onClick={resumeSession}
                  aria-label="Resume session"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Play className="h-4 w-4" />
                </button>
              )}
              <button
                onClick={() => void stopAndSaveSession()}
                aria-label="Stop and save session"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--text)] text-[var(--bg)] hover:opacity-90 cursor-pointer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="gv-mobile-nav fixed z-30 md:hidden" aria-label="Primary mobile navigation">
        {MOBILE_NAV.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              title={item.label}
              className={cn("gv-mobile-nav-item", active ? "is-active" : "")}
            >
              <Icon aria-hidden="true" />
              <span className="gv-mobile-nav-label">{item.label}</span>
            </Link>
          );
        })}
        <button
          ref={mobileMenuTriggerRef}
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={mobileMenuOpen}
          className={cn("gv-mobile-nav-item cursor-pointer", mobileMenuOpen ? "is-active" : "")}
        >
          <Menu aria-hidden="true" />
          <span className="gv-mobile-nav-label">More</span>
        </button>
      </nav>

      {/* Mobile Navigation Drawer */}
      <div
        className={cn(
          "gv-mobile-drawer-root fixed inset-0 z-50 md:hidden transition-opacity duration-200",
          mobileMenuOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
        )}
        aria-hidden={!mobileMenuOpen}
      >
        <div
          className="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
          onClick={() => setMobileMenuOpen(false)}
        />
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className={cn(
            "gv-mobile-drawer absolute bottom-0 left-0 right-0 max-h-[82dvh] overflow-y-auto rounded-t-[26px] border-t border-[var(--border)] bg-[var(--surface)] px-4 pt-3 pb-[calc(20px+env(safe-area-inset-bottom))] shadow-2xl transition-transform duration-250 ease-out",
            mobileMenuOpen ? "translate-y-0" : "translate-y-full"
          )}
        >
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-strong)]" />
          <div className="mb-3 flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--text)] text-[var(--bg)]">
                <Gamepad2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-extrabold text-[var(--text)]">GameVault</p>
                {data && (
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    @{data.profile.username}
                  </p>
                )}
              </div>
            </div>
            <button
              ref={mobileDrawerCloseRef}
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                mobileMenuTriggerRef.current?.focus();
              }}
              aria-label="Close navigation menu"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {NAV_ITEMS.map((item) => {
              const active =
                item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-sm font-semibold transition-colors",
                    active
                      ? "border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] bg-[var(--surface-subtle)]/50 text-[var(--text-secondary)] hover:text-[var(--text)]"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          {data?.connectedAccounts && (
            <div className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)]/55 p-3">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                Connected accounts
              </p>
              <div className="grid grid-cols-2 gap-2">
                {(["psn", "xbox"] as const).map((slug) => {
                  const account = data.connectedAccounts.find((c) => c.platformSlug === slug);
                  const connected = account?.status === "connected";
                  return (
                    <div
                      key={slug}
                      className="flex items-center gap-2 rounded-xl bg-[var(--surface)] px-2.5 py-2 border border-[var(--border)]/70"
                    >
                      <span
                        className={cn(
                          "h-2 w-2 shrink-0 rounded-full",
                          connected ? "bg-emerald-500" : "bg-[var(--text-muted)]/50"
                        )}
                      />
                      <span className="truncate text-xs font-semibold text-[var(--text)]">
                        {slug === "psn" ? "PlayStation" : "Xbox"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              void handleLogout();
            }}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50 py-3 text-sm font-semibold text-red-600 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-400 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign out</span>
          </button>
        </aside>
      </div>
    </div>
  );
}
