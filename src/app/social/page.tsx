"use client";

import * as React from "react";
import { Award, Check, Trophy, UserMinus, UserPlus, X } from "lucide-react";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Button,
  Card,
  Input,
  PageHeader,
  Skeleton,
} from "@/components/ui/primitives";
import { cn, formatHours } from "@/lib/utils";
import type { FriendProfileSummary } from "@/types/gamevault";

type BoardMetric = "playtime" | "completed" | "psn" | "xbox";

export default function SocialPage() {
  const { data, loading, refresh, toast } = useGameVault();
  const [username, setUsername] = React.useState("");
  const [metric, setMetric] = React.useState<BoardMetric>("playtime");
  const [compareFriend, setCompareFriend] = React.useState<FriendProfileSummary | null>(
    null
  );

  if (loading || !data) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  const incoming = data.friends.filter((f) => f.friendshipStatus === "incoming");
  const accepted = data.friends.filter((f) => f.friendshipStatus === "accepted");
  const pending = data.friends.filter((f) => f.friendshipStatus === "pending");

  const board = [...data.leaderboard].sort((a, b) => {
    if (metric === "completed") return b.gamesCompleted - a.gamesCompleted;
    if (metric === "psn") return b.psTrophiesUnlocked - a.psTrophiesUnlocked;
    if (metric === "xbox") return b.xboxGamerscoreGained - a.xboxGamerscoreGained;
    return b.playtimeMinutes - a.playtimeMinutes;
  });

  const runAction = async (
    action: "send" | "accept" | "decline" | "remove",
    payload: { targetId?: string; username?: string }
  ) => {
    const res = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (res.ok) {
      toast(
        action === "send"
          ? "Friend request sent."
          : action === "accept"
          ? "Friend request accepted."
          : action === "decline"
          ? "Request declined."
          : "Friend removed.",
        "success"
      );
      if (action === "send") setUsername("");
      if (action === "remove") setCompareFriend(null);
      await refresh();
    } else {
      toast(json.error ?? "Friend action failed.", "error");
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compete & Compare"
        title="Friends & Leaderboards"
        description="Monthly competitions across playtime, completions, PlayStation trophies, and Xbox Gamerscore. Respects each player's privacy preferences."
      />

      {/* Incoming requests */}
      {incoming.length > 0 && (
        <Card className="p-4 border-sky-200 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20">
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-800 dark:text-sky-300 mb-3">
            Incoming Friend Requests ({incoming.length})
          </p>
          <div className="space-y-2">
            {incoming.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3.5 py-2.5"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
                    {f.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-semibold">{f.displayName}</p>
                    <p className="text-xs text-[var(--text-muted)]">@{f.username}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    onClick={() =>
                      void runAction("accept", { targetId: f.friendshipId ?? f.id })
                    }
                  >
                    <Check className="h-3.5 w-3.5" />
                    Accept
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void runAction("decline", { targetId: f.friendshipId ?? f.id })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Monthly Leaderboard */}
        <Card className="lg:col-span-2 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">
                Monthly Leaderboard ({new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })})
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Rankings update as sessions and verified stats come in
              </p>
            </div>
            <div className="inline-flex flex-wrap rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-1">
              {(
                [
                  ["playtime", "Playtime"],
                  ["completed", "Completed"],
                  ["psn", "PS Trophies"],
                  ["xbox", "Gamerscore"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setMetric(id)}
                  className={cn(
                    "rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer",
                    metric === id
                      ? "bg-[var(--surface)] text-[var(--text)] shadow-2xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text)]"
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="divide-y divide-[var(--border)]">
            {board.map((row, idx) => (
              <div
                key={row.userId}
                className={cn(
                  "flex items-center justify-between gap-3 py-3.5 px-2 rounded-xl",
                  row.isCurrentUser && "bg-[var(--surface-subtle)]/70"
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={cn(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold",
                      idx === 0
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                        : "bg-[var(--surface-subtle)] text-[var(--text-muted)]"
                    )}
                  >
                    {idx + 1}
                  </span>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">
                    {row.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">
                      {row.displayName}{" "}
                      {row.isCurrentUser && (
                        <span className="text-[11px] font-medium text-[var(--text-muted)]">
                          (You)
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">@{row.username}</p>
                  </div>
                </div>
                <span className="font-mono text-sm font-bold tabular-nums shrink-0">
                  {metric === "playtime"
                    ? formatHours(row.playtimeMinutes)
                    : metric === "completed"
                    ? `${row.gamesCompleted} games`
                    : metric === "psn"
                    ? `${row.psTrophiesUnlocked} trophies`
                    : `${row.xboxGamerscoreGained.toLocaleString()}G`}
                </span>
              </div>
            ))}
          </div>
        </Card>

        {/* Friends List & Add Friend */}
        <div className="space-y-5">
          <Card className="space-y-4">
            <h2 className="text-base font-bold">Add a Friend</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (username.trim().length < 3) return;
                void runAction("send", { username: username.trim() });
              }}
              className="flex gap-2"
            >
              <Input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="@username"
              />
              <Button type="submit" size="icon" aria-label="Send friend request">
                <UserPlus className="h-4 w-4" />
              </Button>
            </form>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-base font-bold">Friends ({accepted.length})</h2>
            {accepted.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/45 p-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{f.displayName}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">@{f.username}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCompareFriend(f)}
                  >
                    Compare
                  </Button>
                  <button
                    onClick={() =>
                      void runAction("remove", { targetId: f.friendshipId ?? f.id })
                    }
                    aria-label="Remove friend"
                    className="rounded-lg p-1.5 text-[var(--text-muted)] hover:text-red-600 cursor-pointer"
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {pending.length > 0 && (
              <div className="pt-2 border-t border-[var(--border)]">
                <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-2">
                  Sent requests ({pending.length})
                </p>
                {pending.map((p) => (
                  <p key={p.id} className="text-xs text-[var(--text-secondary)]">
                    @{p.username} · Pending
                  </p>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Head-to-Head Comparison Panel */}
      {compareFriend?.stats && (
        <Card className="space-y-4 border-[var(--border-strong)]">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold">
              Head-to-Head: {data.profile.displayName} vs {compareFriend.displayName}
            </h2>
            <button
              onClick={() => setCompareFriend(null)}
              className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-center">
            {[
              {
                label: "Total Playtime",
                you: formatHours(data.summary.totalPlaytimeMinutes),
                them: formatHours(compareFriend.stats.totalPlaytimeMinutes),
              },
              {
                label: "Games Completed",
                you: String(data.summary.gamesCompleted),
                them: String(compareFriend.stats.gamesCompleted),
              },
              {
                label: "PS Platinums",
                you: String(data.summary.psTrophies.platinum),
                them: String(compareFriend.stats.psTrophies.platinum),
                icon: Trophy,
              },
              {
                label: "Xbox Gamerscore",
                you: `${data.summary.xboxStats.gamerscoreEarned.toLocaleString()}G`,
                them: `${compareFriend.stats.xboxGamerscore.toLocaleString()}G`,
                icon: Award,
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-4 space-y-2"
              >
                <p className="text-xs font-medium text-[var(--text-muted)]">{stat.label}</p>
                <div className="flex items-baseline justify-center gap-3 font-mono tabular-nums">
                  <div>
                    <p className="text-lg font-bold">{stat.you}</p>
                    <p className="text-[10px] text-[var(--text-muted)]">You</p>
                  </div>
                  <span className="text-xs text-[var(--text-muted)]">vs</span>
                  <div>
                    <p className="text-lg font-bold text-[var(--text-secondary)]">
                      {stat.them}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      @{compareFriend.username}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full min-w-[420px] text-left text-xs">
              <thead className="bg-[var(--surface-subtle)] text-[var(--text-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">Platform Metric</th>
                  <th className="px-3 py-2 font-semibold">You</th>
                  <th className="px-3 py-2 font-semibold">@{compareFriend.username}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)] font-mono tabular-nums">
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--text-secondary)]">PS Trophies (P / G / S / B)</td>
                  <td className="px-3 py-2">{data.summary.psTrophies.platinum} / {data.summary.psTrophies.gold} / {data.summary.psTrophies.silver} / {data.summary.psTrophies.bronze}</td>
                  <td className="px-3 py-2">{compareFriend.stats.psTrophies.platinum} / {compareFriend.stats.psTrophies.gold} / {compareFriend.stats.psTrophies.silver} / {compareFriend.stats.psTrophies.bronze}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--text-secondary)]">Xbox Gamerscore</td>
                  <td className="px-3 py-2">{data.summary.xboxStats.gamerscoreEarned.toLocaleString()}G</td>
                  <td className="px-3 py-2">{compareFriend.stats.xboxGamerscore.toLocaleString()}G</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--text-secondary)]">Total Playtime</td>
                  <td className="px-3 py-2">{formatHours(data.summary.totalPlaytimeMinutes)}</td>
                  <td className="px-3 py-2">{formatHours(compareFriend.stats.totalPlaytimeMinutes)}</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-sans text-[var(--text-secondary)]">Monthly Playtime (Friend 30d)</td>
                  <td className="px-3 py-2">{formatHours(data.leaderboard.find((e) => e.isCurrentUser)?.playtimeMinutes ?? 0)}</td>
                  <td className="px-3 py-2">{formatHours(compareFriend.stats.monthlyMinutes)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
