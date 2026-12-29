"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useGameVault } from "@/components/providers/gamevault-provider";
import {
  Card,
  PageHeader,
  Select,
  Skeleton,
  SourceBadge,
} from "@/components/ui/primitives";
import { cn, formatHours, formatMinutes } from "@/lib/utils";

export default function AnalyticsPage() {
  const { data, loading } = useGameVault();
  const [rangeDays, setRangeDays] = React.useState<"7" | "30" | "90" | "all">("30");
  const [platformFilter, setPlatformFilter] = React.useState<"all" | "ps" | "xbox">("all");

  if (loading || !data) {
    return (
      <div className="gv-analytics-page space-y-6">
        <Skeleton className="h-14 w-1/2" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const cutoffIso =
    rangeDays === "all"
      ? "0000-01-01"
      : (() => {
          const d = new Date();
          d.setDate(d.getDate() - Number(rangeDays));
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        })();

  const filteredSnaps = data.playtimeSnapshots.filter((s) => {
    if (s.snapshotDate < cutoffIso) return false;
    if (platformFilter === "ps" && s.platformSlug !== "ps5" && s.platformSlug !== "ps4")
      return false;
    if (
      platformFilter === "xbox" &&
      s.platformSlug !== "xbox-series-x" &&
      s.platformSlug !== "xbox-one"
    )
      return false;
    return true;
  });

  const totalRangeMinutes = filteredSnaps.reduce((s, x) => s + x.deltaMinutes, 0) + data.playSessions.filter((session) => session.startedAt.slice(0, 10) >= cutoffIso && (platformFilter === "all" || (platformFilter === "ps" ? session.platformSlug === "ps5" || session.platformSlug === "ps4" : session.platformSlug === "xbox-series-x" || session.platformSlug === "xbox-one"))).reduce((sum, session) => sum + session.durationSeconds / 60, 0);
  const filteredSessions = data.playSessions.filter((s) => {
    if (s.startedAt.slice(0, 10) < cutoffIso) return false;
    if (platformFilter === "ps" && s.platformSlug !== "ps5" && s.platformSlug !== "ps4")
      return false;
    if (
      platformFilter === "xbox" &&
      s.platformSlug !== "xbox-series-x" &&
      s.platformSlug !== "xbox-one"
    )
      return false;
    return true;
  });
  const avgSessionMin =
    filteredSessions.length > 0
      ? Math.round(
          filteredSessions.reduce((s, x) => s + x.durationSeconds / 60, 0) /
            filteredSessions.length
        )
      : 0;

  // Daily trend
  const dailyMap = new Map<string, number>();
  for (const s of filteredSnaps) {
    dailyMap.set(s.snapshotDate, (dailyMap.get(s.snapshotDate) ?? 0) + s.deltaMinutes);
  }
  for (const session of filteredSessions) {
    const day = session.startedAt.slice(0, 10);
    dailyMap.set(day, (dailyMap.get(day) ?? 0) + session.durationSeconds / 60);
  }
  const trendData = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, mins]) => ({
      date: date.slice(5),
      hours: Number((mins / 60).toFixed(1)),
    }));

  // Most active days of week
  const dowLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dowTotals = [0, 0, 0, 0, 0, 0, 0];
  for (const s of filteredSnaps) {
    const idx = new Date(`${s.snapshotDate}T12:00:00`).getDay();
    dowTotals[idx] = (dowTotals[idx] ?? 0) + s.deltaMinutes;
  }
  for (const session of filteredSessions) {
    const idx = new Date(`${session.startedAt.slice(0, 10)}T12:00:00`).getDay();
    dowTotals[idx] = (dowTotals[idx] ?? 0) + session.durationSeconds / 60;
  }
  const dowData = dowLabels.map((day, idx) => ({
    day,
    hours: Number(((dowTotals[idx] ?? 0) / 60).toFixed(1)),
  }));
  const peakDay = [...dowData].sort((a, b) => b.hours - a.hours)[0]?.day ?? "—";

  // Genre distribution uses activity within the same selected date/platform scope.
  const activityByGame = new Map<string, number>();
  for (const snapshot of filteredSnaps) {
    const userGame = data.userGames.find((record) => record.id === snapshot.userGameId);
    if (userGame) activityByGame.set(userGame.gameId, (activityByGame.get(userGame.gameId) ?? 0) + snapshot.deltaMinutes);
  }
  for (const session of filteredSessions) {
    activityByGame.set(session.gameId, (activityByGame.get(session.gameId) ?? 0) + session.durationSeconds / 60);
  }
  const genreMap = new Map<string, number>();
  for (const entry of data.unifiedLibrary) {
    const mins = activityByGame.get(entry.game.id) ?? 0;
    if (mins <= 0) continue;
    for (const genre of entry.game.genres) genreMap.set(genre, (genreMap.get(genre) ?? 0) + mins);
  }
  const genreData = Array.from(genreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([genre, mins]) => ({ genre, hours: Number((mins / 60).toFixed(1)) }));

  // 90-day calendar heatmap — local dates
  const calendarDays = Array.from({ length: 84 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (83 - idx));
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const mins = filteredSnaps
      .filter((s) => s.snapshotDate === key)
      .reduce((sum, s) => sum + s.deltaMinutes, 0) + filteredSessions
      .filter((session) => session.startedAt.slice(0, 10) === key)
      .reduce((sum, session) => sum + session.durationSeconds / 60, 0);
    return { date: key, mins };
  });

  const palette = ["#1d3557", "#0052cc", "#107c41", "#b78b2e", "#8a3333", "#5c5952"];

  return (
    <div className="gv-analytics-page space-y-6">
      <PageHeader
        eyebrow="Gaming Intelligence"
        title="Analytics & History"
        description="Explore trends across daily snapshots, platform share, genres, and session duration. Missing historical days are never invented."
        actions={
          <>
            <Select
              value={rangeDays}
              onChange={(e) => setRangeDays(e.target.value as typeof rangeDays)}
              aria-label="Date range"
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="all">All snapshots</option>
            </Select>
            <Select
              value={platformFilter}
              onChange={(e) => setPlatformFilter(e.target.value as typeof platformFilter)}
              aria-label="Platform filter"
            >
              <option value="all">All platforms</option>
              <option value="ps">PlayStation</option>
              <option value="xbox">Xbox</option>
            </Select>
          </>
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Range Playtime</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {formatHours(totalRangeMinutes)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Avg Session</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {avgSessionMin > 0 ? formatMinutes(avgSessionMin) : "—"}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Most Active Day</p>
          <p className="mt-2 text-2xl font-bold">{peakDay}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Active Days</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
            {dailyMap.size}
          </p>
        </Card>
      </div>

      {/* Playtime Trend */}
      <Card>
        <div className="mb-4">
          <h2 className="text-base font-bold">Playtime Trend</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Daily logged hours within the selected window
          </p>
        </div>
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="gvArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1d3557" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#1d3557" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "var(--text-muted)", fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => `${v}h`}
                tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                width={34}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "var(--surface)",
                  borderColor: "var(--border)",
                  borderRadius: 12,
                  fontSize: 12,
                }}
              />
              <Area
                type="monotone"
                dataKey="hours"
                name="Hours"
                stroke="#1d3557"
                strokeWidth={2.5}
                fill="url(#gvArea)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Most Active Days + Genre Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card>
          <h2 className="text-base font-bold mb-1">Most Active Days</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Cumulative hours grouped by weekday
          </p>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dowData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{ fill: "var(--text-muted)", fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tickFormatter={(v) => `${v}h`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} width={34} />
                <Tooltip contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="hours" name="Hours" fill="#0052CC" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-bold mb-1">Genre Distribution</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">
            Total library hours weighted by genre tags
          </p>
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={genreData} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                <XAxis type="number" axisLine={false} tickLine={false} tickFormatter={(v) => `${v}h`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                <YAxis type="category" dataKey="genre" axisLine={false} tickLine={false} tick={{ fill: "var(--text)", fontSize: 12 }} width={86} />
                <Tooltip contentStyle={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", borderRadius: 12, fontSize: 12 }} />
                <Bar dataKey="hours" name="Hours" radius={[0, 6, 6, 0]}>
                  {genreData.map((entry, idx) => (
                    <Cell key={entry.genre} fill={palette[idx % palette.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* 12-Week Gaming Calendar Heatmap */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-bold">Gaming Calendar (Last 12 Weeks)</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Daily intensity recorded from sessions & snapshots
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span>Less</span>
            <span className="h-3 w-3 rounded-[4px] bg-[var(--surface-subtle)] border border-[var(--border)]" />
            <span className="h-3 w-3 rounded-[4px] bg-[#107C41]/30" />
            <span className="h-3 w-3 rounded-[4px] bg-[#107C41]/60" />
            <span className="h-3 w-3 rounded-[4px] bg-[#107C41]" />
            <span>More</span>
          </div>
        </div>
        <div className="grid grid-cols-12 sm:grid-cols-14 md:grid-cols-21 gap-1.5">
          {calendarDays.map((day) => {
            const level =
              day.mins === 0
                ? "bg-[var(--surface-subtle)] border border-[var(--border)]/60"
                : day.mins < 60
                ? "bg-[#107C41]/25"
                : day.mins < 120
                ? "bg-[#107C41]/55"
                : day.mins < 180
                ? "bg-[#107C41]/80"
                : "bg-[#107C41]";
            return (
              <div
                key={day.date}
                title={`${day.date}: ${formatMinutes(day.mins)}`}
                className={cn("aspect-square rounded-[5px] transition-transform hover:scale-110", level)}
              />
            );
          })}
        </div>
      </Card>

      {/* Data Source Breakdown */}
      <Card>
        <h2 className="text-base font-bold mb-3">Data Source Provenance</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {(
            [
              ["platform_sync", data.summary.sourceTotals.platform_sync],
              ["session_tracker", data.summary.sourceTotals.session_tracker],
              ["manual", data.summary.sourceTotals.manual],
              ["imported", data.summary.sourceTotals.imported],
            ] as const
          ).map(([source, mins]) => (
            <div
              key={source}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/50 p-4 space-y-2"
            >
              <SourceBadge source={source} short={false} />
              <p className="font-mono text-2xl font-bold tabular-nums">
                {formatHours(mins)}
              </p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
