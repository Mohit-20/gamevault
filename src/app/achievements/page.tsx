"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Circle, Lock } from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Card,
  CoverArt,
  Skeleton,
  SourceBadge,
  TrophyTierBadge,
} from "@/components/ui/primitives";
import { Reveal, RingProgress } from "@/components/ui/spatial";
import { cn, formatRelativeDate } from "@/lib/utils";

export default function AchievementsPage() {
  const { data, loading } = useGameVault();
  const [tab, setTab] = React.useState<"unified" | "psn" | "xbox">("unified");
  const [statusFilter, setStatusFilter] = React.useState<"all" | "unlocked" | "locked">("all");

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Skeleton className="h-44" />
          <Skeleton className="h-44" />
        </div>
      </div>
    );
  }

  const uaByAch = new Map(data.userAchievements.map((ua) => [ua.achievementId, ua]));
  const gameById = new Map(data.games.map((g) => [g.id, g]));
  const { psTrophies, xboxStats } = data.summary;

  // Authoritative profile-level summaries captured during sync (never mixed
  // into row counts or fabricated into individual achievements).
  const psAccount = data.connectedAccounts.find((a) => a.platformSlug === "psn");
  const xboxAccount = data.connectedAccounts.find((a) => a.platformSlug === "xbox");
  const psMetaEarned = psAccount?.metadata?.earnedTrophies as
    | { bronze?: number; silver?: number; gold?: number; platinum?: number }
    | undefined;
  const psProfileTotal = psMetaEarned
    ? (psMetaEarned.bronze ?? 0) +
      (psMetaEarned.silver ?? 0) +
      (psMetaEarned.gold ?? 0) +
      (psMetaEarned.platinum ?? 0)
    : null;
  const xboxProfileGamerscore =
    typeof xboxAccount?.metadata?.gamerscore === "number"
      ? (xboxAccount.metadata.gamerscore as number)
      : null;
  const xboxRemaining = Math.max(0, xboxStats.total - xboxStats.unlocked);

  const filtered = data.achievements
    .filter((a) => {
      if (tab !== "unified" && a.platformSlug !== tab) return false;
      const unlocked = uaByAch.get(a.id)?.unlocked ?? false;
      if (statusFilter === "unlocked" && !unlocked) return false;
      if (statusFilter === "locked" && unlocked) return false;
      return true;
    })
    .sort((a, b) => {
      const ua = uaByAch.get(a.id)?.unlockedAt ?? "";
      const ub = uaByAch.get(b.id)?.unlockedAt ?? "";
      return ub.localeCompare(ua);
    });

  return (
    <div className="space-y-6">
      <Reveal>
        <div className="relative overflow-hidden rounded-3xl border border-[var(--border-strong)] bg-[#080a0f] px-6 py-8 sm:px-9 sm:py-10 text-white shadow-2xl">
          <img
            src="/images/trophy-monolith.png"
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-full sm:w-3/5 object-cover object-center opacity-70"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#080a0f] via-[#080a0f]/90 to-[#080a0f]/25"
          />
          <div className="relative z-10 max-w-xl space-y-2">
            <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#f5b942]">
              Trophies &amp; Gamerscore
            </p>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-[-0.04em]">
              Achievements &amp; Trophies
            </h1>
            <p className="text-xs sm:text-sm text-white/75 leading-relaxed">
              Unified timeline without conflating incompatible scoring systems — PlayStation Trophy tiers and Xbox Gamerscore stay strictly separated.
            </p>
          </div>
        </div>
      </Reveal>

      {/* Separated Platform Scorecards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card className="p-6 space-y-5 border-[#0052CC]/20 dark:border-[#2E74E6]/30">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0052CC] dark:text-[#7EB2FF]">
                PlayStation Network
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight mt-1 tabular-nums">
                {psTrophies.total}{" "}
                <span className="text-base font-medium text-[var(--text-muted)]">
                  / {psTrophies.available} trophies
                </span>
              </h2>
            </div>
            <RingProgress
              value={psTrophies.available > 0 ? Math.round((psTrophies.total / psTrophies.available) * 100) : 0}
              size={52}
              stroke={4.5}
              color="#4d8ef0"
            />
          </div>
          <div className="grid grid-cols-4 gap-2.5 text-center">
            {[
              { label: "Platinum", val: psTrophies.platinum, cls: "text-indigo-700 dark:text-indigo-300" },
              { label: "Gold", val: psTrophies.gold, cls: "text-amber-700 dark:text-amber-300" },
              { label: "Silver", val: psTrophies.silver, cls: "text-slate-700 dark:text-slate-200" },
              { label: "Bronze", val: psTrophies.bronze, cls: "text-orange-700 dark:text-orange-300" },
            ].map((tier) => (
              <div
                key={tier.label}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 py-2.5 px-2"
              >
                <p className={cn("font-mono text-xl font-bold tabular-nums", tier.cls)}>
                  {tier.val}
                </p>
                <p className="text-[11px] font-medium text-[var(--text-muted)]">
                  {tier.label}
                </p>
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Overall completion</span>
              <span className="font-mono font-semibold tabular-nums">
                {psTrophies.available > 0
                  ? `${Math.round((psTrophies.total / psTrophies.available) * 100)}%`
                  : "—"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0052CC]"
                style={{
                  width: `${psTrophies.available > 0 ? Math.round((psTrophies.total / psTrophies.available) * 100) : 0}%`,
                }}
              />
            </div>
            {psProfileTotal !== null && psProfileTotal !== psTrophies.total && (
              <p className="pt-1 text-[11px] text-amber-700 dark:text-amber-300">
                PSN profile summary reports {psProfileTotal.toLocaleString()} earned trophies; {psTrophies.total.toLocaleString()} are synced in detail. Run a PSN sync in Settings to refresh missing titles.
              </p>
            )}
          </div>
        </Card>

        <Card className="p-6 space-y-5 border-[#107C41]/20 dark:border-[#1EA85B]/30">
          <div className="flex items-start justify-between">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#107C41] dark:text-[#6EE7A0]">
                Xbox Live
              </span>
              <h2 className="text-2xl font-extrabold tracking-tight mt-1 tabular-nums">
                {xboxStats.gamerscoreEarned.toLocaleString()}G{" "}
                <span className="text-base font-medium text-[var(--text-muted)]">
                  / {xboxStats.gamerscoreTotal.toLocaleString()}G
                </span>
              </h2>
            </div>
            <RingProgress
              value={xboxStats.total > 0 ? Math.round((xboxStats.unlocked / xboxStats.total) * 100) : 0}
              size={52}
              stroke={4.5}
              color="#2dd47a"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 text-center">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 py-2.5">
              <p className="font-mono text-xl font-bold tabular-nums text-[#107C41] dark:text-[#6EE7A0]">
                {xboxStats.unlocked}
              </p>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Unlocked achievements
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/60 py-2.5">
              <p className="font-mono text-xl font-bold tabular-nums">
                {xboxRemaining}
              </p>
              <p className="text-[11px] font-medium text-[var(--text-muted)]">
                Remaining
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-[var(--text-secondary)]">Overall completion</span>
              <span className="font-mono font-semibold tabular-nums">
                {xboxStats.total > 0
                  ? `${Math.round((xboxStats.unlocked / xboxStats.total) * 100)}%`
                  : "—"}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[var(--surface-subtle)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#107C41]"
                style={{
                  width: `${xboxStats.total > 0 ? Math.round((xboxStats.unlocked / xboxStats.total) * 100) : 0}%`,
                }}
              />
            </div>
            {xboxProfileGamerscore !== null &&
              xboxProfileGamerscore !== xboxStats.gamerscoreEarned && (
                <p className="pt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  Xbox profile summary reports {xboxProfileGamerscore.toLocaleString()}G earned; {xboxStats.gamerscoreEarned.toLocaleString()}G ({xboxStats.unlocked} achievements) are synced in detail. Run an Xbox sync in Settings to fetch remaining titles.
                </p>
              )}
          </div>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
          {[
            { id: "unified", label: "All platforms" },
            { id: "psn", label: "PlayStation Trophies" },
            { id: "xbox", label: "Xbox Achievements" },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                tab === item.id
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
          {(["all", "unlocked", "locked"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={cn(
                "rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition cursor-pointer",
                statusFilter === s
                  ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]"
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {filtered.map((ach) => {
          const ua = uaByAch.get(ach.id);
          const game = gameById.get(ach.gameId);
          return (
            <Link
              key={ach.id}
              href={`/library/${ach.gameId}`}
              className="gv-card gv-card-hover gv-surface-sheen p-4 flex items-start gap-3.5"
            >
              <div className="w-11 shrink-0">
                <CoverArt src={game?.coverUrl ?? null} title={game?.title ?? "Game"} />
              </div>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {ua?.unlocked ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    ) : ach.isHidden ? (
                      <Lock className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
                    ) : (
                      <Circle className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
                    )}
                    <p className="text-sm font-bold truncate">{ach.title}</p>
                  </div>
                  {ach.platformSlug === "psn" && ach.trophyTier ? (
                    <TrophyTierBadge tier={ach.trophyTier} />
                  ) : (
                    <span className="shrink-0 rounded-full border border-[#107C41]/25 bg-[#107C41]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0C6635] dark:text-[#6EE7A0]">
                      {ach.gamerscore}G
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                  {ach.description}
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                  <span>
                    {game?.title}
                    {ua?.unlockedAt ? ` · ${formatRelativeDate(ua.unlockedAt)}` : ua?.progressPercent ? ` · ${ua.progressPercent}%` : ""}
                  </span>
                  <div className="flex items-center gap-2">
                    {ach.rarityPercent !== null && (
                      <span className="font-mono tabular-nums">{ach.rarityPercent}% rare</span>
                    )}
                    {ua && <SourceBadge source={ua.source} />}
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
