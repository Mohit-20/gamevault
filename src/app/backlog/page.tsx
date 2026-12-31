"use client";

import * as React from "react";
import Link from "next/link";
import { Bookmark, Clock, Star } from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Card,
  CoverArt,
  EmptyState,
  PageHeader,
  PlatformBadge,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
import { cn, formatHours } from "@/lib/utils";
import type { GameStatus } from "@/types/gamevault";

const STATUS_TABS: Array<{ id: GameStatus; label: string }> = [
  { id: "playing", label: "Playing" },
  { id: "backlog", label: "Backlog" },
  { id: "wishlist", label: "Wishlist" },
  { id: "paused", label: "Paused" },
  { id: "completed", label: "Completed" },
  { id: "dropped", label: "Dropped" },
];

const PRIORITY_LABELS: Record<number, { label: string; cls: string }> = {
  1: { label: "P1 · High", cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800" },
  2: { label: "P2 · Next", cls: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800" },
  3: { label: "P3 · Normal", cls: "bg-stone-100 text-stone-700 border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700" },
  4: { label: "P4 · Low", cls: "bg-stone-50 text-stone-500 border-stone-200 dark:bg-stone-900 dark:text-stone-400 dark:border-stone-700" },
  5: { label: "P5 · Someday", cls: "bg-stone-50 text-stone-500 border-stone-200 dark:bg-stone-900 dark:text-stone-400 dark:border-stone-700" },
};

export default function BacklogPage() {
  const { data, loading, refresh, toast } = useGameVault();
  const [activeTab, setActiveTab] = React.useState<GameStatus>("backlog");
  const [monthlyGoal, setMonthlyGoal] = React.useState(2);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("gamevault-monthly-goal");
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 20) setMonthlyGoal(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const saveMonthlyGoal = (next: number) => {
    setMonthlyGoal(next);
    try {
      window.localStorage.setItem("gamevault-monthly-goal", String(next));
    } catch {
      // ignore storage errors
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const gameById = new Map(data.games.map((g) => [g.id, g]));
  const counts: Record<GameStatus, number> = {
    playing: 0,
    backlog: 0,
    wishlist: 0,
    paused: 0,
    completed: 0,
    dropped: 0,
  };
  for (const ug of data.userGames) {
    counts[ug.status] += 1;
  }

  const items = data.userGames
    .filter((ug) => ug.status === activeTab)
    .sort((a, b) => a.priority - b.priority);

  const totalEstimatedHours = items.reduce((sum, ug) => {
    const est = gameById.get(ug.gameId)?.estimatedHours ?? 0;
    return sum + est;
  }, 0);

  const updateRecord = async (
    id: string,
    patch: { status?: GameStatus; priority?: number; targetMonth?: string | null }
  ) => {
    const res = await fetch("/api/backlog", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userGameId: id, ...patch }),
    });
    if (res.ok) {
      toast("Backlog updated.", "success");
      await refresh();
    } else {
      toast("Could not update backlog item.", "error");
    }
  };

  // Activity-based recommendations from real library genres & priority
  const completedGenreCounts = new Map<string, number>();
  for (const ug of data.userGames) {
    if (ug.status === "completed" || ug.status === "playing") {
      const g = gameById.get(ug.gameId);
      for (const genre of g?.genres ?? []) {
        completedGenreCounts.set(genre, (completedGenreCounts.get(genre) ?? 0) + 1);
      }
    }
  }
  const recommendations = data.userGames
    .filter((ug) => ug.status === "backlog")
    .map((ug) => {
      const g = gameById.get(ug.gameId);
      const genreScore = (g?.genres ?? []).reduce(
        (sum, genre) => sum + (completedGenreCounts.get(genre) ?? 0),
        0
      );
      const priorityScore = (6 - ug.priority) * 3;
      const hoursBonus = g?.estimatedHours && g.estimatedHours <= 25 ? 2 : 0;
      return { ug, game: g, score: genreScore + priorityScore + hoursBonus };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const nowMonthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
  const completedThisMonth = data.userGames.filter(
    (ug) => ug.status === "completed" && ug.completedAt?.startsWith(nowMonthKey)
  ).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planning & Queue"
        title="Backlog & Wishlist"
        description="Organize what to play next, track priorities, estimated completion hours, and wishlist targets across PS5 and Xbox."
      />

      {/* Monthly Completion Goal & Recommended Next */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Monthly completion goal
            </span>
            <Select
              aria-label="Monthly completion goal"
              value={String(monthlyGoal)}
              onChange={(e) => saveMonthlyGoal(Number(e.target.value))}
              className="h-8 min-w-[90px] text-xs"
            >
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={String(n)}>
                  {n} / mo
                </option>
              ))}
            </Select>
          </div>
          <p className="font-mono text-2xl font-bold tabular-nums text-[var(--text)]">
            {completedThisMonth} / {monthlyGoal}
          </p>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round((completedThisMonth / Math.max(1, monthlyGoal)) * 100))}%` }}
            />
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Goal preference is saved locally on this device.
          </p>
        </Card>

        <Card className="lg:col-span-2 p-4 space-y-2.5">
          <p className="text-xs font-semibold text-[var(--text-secondary)]">
            Recommended next (based on your priority &amp; played genres)
          </p>
          {recommendations.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-2">
              Add games to your backlog to see tailored picks here.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {recommendations.map(({ ug, game }) => (
                <Link
                  key={ug.id}
                  href={`/library/${ug.gameId}`}
                  className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-3 hover:bg-[var(--surface-hover)] transition-colors"
                >
                  <p className="truncate text-xs font-bold text-[var(--text)]">
                    {game?.title ?? "Untitled"}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                    P{ug.priority} · {game?.estimatedHours ? `~${game.estimatedHours}h` : "Length unknown"}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition cursor-pointer",
              activeTab === t.id
                ? "border-[var(--text)] bg-[var(--text)] text-[var(--bg)] shadow-xs"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
            )}
          >
            {t.label}
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums",
                activeTab === t.id
                  ? "bg-white/20 text-inherit"
                  : "bg-[var(--surface-subtle)] text-[var(--text-muted)]"
              )}
            >
              {counts[t.id]}
            </span>
          </button>
        ))}
      </div>

      {/* Queue estimate */}
      {items.length > 0 && totalEstimatedHours > 0 && (
        <Card className="p-4 flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-subtle)]/55">
          <p className="text-xs font-medium text-[var(--text-secondary)] flex items-center gap-2">
            <Clock className="h-4 w-4" />
            Estimated time to finish this{" "}
            <strong className="text-[var(--text)] capitalize">{activeTab}</strong> list:
          </p>
          <span className="font-mono text-sm font-bold tabular-nums">
            ~{totalEstimatedHours} hours
          </span>
        </Card>
      )}

      {items.length === 0 ? (
        <EmptyState
          icon={<Bookmark className="h-5 w-5" />}
          title={`Nothing in ${activeTab}`}
          description="Move any game here from your Library or another queue tab."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((ug) => {
            const game = gameById.get(ug.gameId);
            const pr = PRIORITY_LABELS[ug.priority] ?? PRIORITY_LABELS[3]!;
            const loggedMins =
              ug.syncedPlaytimeMinutes +
              ug.sessionPlaytimeMinutes +
              ug.manualPlaytimeMinutes +
              ug.importedPlaytimeMinutes;

            return (
              <Card key={ug.id} className="p-4 flex gap-4">
                <Link href={`/library/${ug.gameId}`} className="w-20 shrink-0">
                  <CoverArt
                    src={game?.coverUrl ?? null}
                    title={game?.title ?? "Game"}
                  />
                </Link>
                <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        href={`/library/${ug.gameId}`}
                        className="text-base font-bold hover:underline truncate"
                      >
                        {game?.title ?? "Unknown"}
                      </Link>
                      {ug.personalRating !== null && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold shrink-0">
                          <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                          {ug.personalRating.toFixed(1)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <PlatformBadge slug={ug.platformSlug} compact />
                      <span
                        className={cn(
                          "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                          pr.cls
                        )}
                      >
                        {pr.label}
                      </span>
                      {game?.estimatedHours && (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          ~{game.estimatedHours}h est.
                        </span>
                      )}
                      {ug.targetPriceCents && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Target ${(ug.targetPriceCents / 100).toFixed(2)}
                        </span>
                      )}
                      {loggedMins > 0 && (
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--text-secondary)]">
                          {formatHours(loggedMins)} played
                        </span>
                      )}
                    </div>
                    {ug.notes && (
                      <p className="mt-2 text-xs text-[var(--text-secondary)] line-clamp-2">
                        {ug.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      className="h-8 text-xs px-2.5"
                      value={ug.status}
                      onChange={(e) =>
                        void updateRecord(ug.id, {
                          status: e.target.value as GameStatus,
                        })
                      }
                      aria-label="Change status"
                    >
                      {STATUS_TABS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                    <Select
                      className="h-8 text-xs px-2.5"
                      value={String(ug.priority)}
                      onChange={(e) =>
                        void updateRecord(ug.id, {
                          priority: Number(e.target.value),
                        })
                      }
                      aria-label="Change priority"
                    >
                      <option value="1">P1 · High</option>
                      <option value="2">P2 · Next</option>
                      <option value="3">P3 · Normal</option>
                      <option value="4">P4 · Low</option>
                      <option value="5">P5 · Someday</option>
                    </Select>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
