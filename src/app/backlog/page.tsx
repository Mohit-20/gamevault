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
    patch: { status?: GameStatus; priority?: number }
  ) => {
    const res = await fetch(`/api/library/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      toast("Updated.", "success");
      await refresh();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Planning & Queue"
        title="Backlog & Wishlist"
        description="Organize what to play next, track priorities, estimated completion hours, and wishlist targets across PS5 and Xbox."
      />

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
