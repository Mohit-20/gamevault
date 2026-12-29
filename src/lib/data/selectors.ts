import { getUserGamePlaytimeBreakdown, localDateKey, localMonthKey } from "@/lib/utils";
import type {
  DataSource,
  GameStatus,
  LeaderboardEntry,
  LocalDatabase,
  PlatformSlug,
  UnifiedGameEntry,
} from "@/types/gamevault";

export interface DailyActivityItem {
  date: string; // YYYY-MM-DD in consistent local timezone
  userGameId: string;
  gameId: string;
  platformSlug: PlatformSlug;
  minutes: number;
  source: DataSource;
}

/**
 * Canonical, non-double-counted daily activity timeline.
 *
 * Strategy:
 * - For `session_tracker` and `manual`, `play_sessions` are the source of truth
 *   using each session's real `startedAt` timestamp converted to local calendar date.
 * - For `platform_sync` and `imported`, forward-only `playtime_snapshots` deltas are used.
 * - Legacy/seed `session_tracker` or `manual` snapshots that have no corresponding
 *   `play_sessions` rows for the same `(userGameId, date, source)` are included without
 *   double-counting sessions that already exist.
 * - Cumulative `user_games` totals are NEVER spread across fabricated historical days.
 */
export function buildDailyActivityItems(
  db: Pick<LocalDatabase, "playSessions" | "playtimeSnapshots" | "userGames">,
  timeZone?: string
): DailyActivityItem[] {
  const gameIdByUserGameId = new Map(db.userGames.map((ug) => [ug.id, ug.gameId]));
  const items: DailyActivityItem[] = [];
  const coveredSessionKeys = new Set<string>();

  for (const session of db.playSessions) {
    const minutes = Math.max(0, session.durationSeconds / 60);
    if (minutes <= 0) continue;
    const date = localDateKey(session.startedAt, timeZone);
    coveredSessionKeys.add(`${session.userGameId}:${date}:${session.source}`);
    items.push({
      date,
      userGameId: session.userGameId,
      gameId: session.gameId,
      platformSlug: session.platformSlug,
      minutes,
      source: session.source,
    });
  }

  for (const snap of db.playtimeSnapshots) {
    if (snap.deltaMinutes <= 0) continue;
    const date = localDateKey(snap.snapshotDate, timeZone);
    if (
      (snap.source === "session_tracker" || snap.source === "manual") &&
      coveredSessionKeys.has(`${snap.userGameId}:${date}:${snap.source}`)
    ) {
      continue;
    }
    const gameId = gameIdByUserGameId.get(snap.userGameId);
    if (!gameId) continue;
    items.push({
      date,
      userGameId: snap.userGameId,
      gameId,
      platformSlug: snap.platformSlug,
      minutes: snap.deltaMinutes,
      source: snap.source,
    });
  }

  return items;
}

const STATUS_PRIORITY: Record<GameStatus, number> = {
  playing: 1,
  paused: 2,
  backlog: 3,
  wishlist: 4,
  completed: 5,
  dropped: 6,
};

/**
 * Collapses platform-specific user_games rows into unified master game entries.
 */
export function buildUnifiedLibrary(db: LocalDatabase): UnifiedGameEntry[] {
  const byGame = new Map<string, typeof db.userGames>();
  for (const ug of db.userGames) {
    const arr = byGame.get(ug.gameId) ?? [];
    arr.push(ug);
    byGame.set(ug.gameId, arr);
  }

  const uaByAch = new Map(db.userAchievements.map((ua) => [ua.achievementId, ua]));
  const reviewByGame = new Map(db.reviews.map((r) => [r.gameId, r]));

  const entries: UnifiedGameEntry[] = [];

  for (const game of db.games) {
    const records = byGame.get(game.id);
    if (!records || records.length === 0) continue;

    let totalPlaytimeMinutes = 0;
    const sourceBreakdown: Record<DataSource, number> = {
      platform_sync: 0,
      session_tracker: 0,
      manual: 0,
      imported: 0,
    };

    let lastPlayedAt: string | null = null;
    for (const r of records) {
      const b = getUserGamePlaytimeBreakdown(r);
      totalPlaytimeMinutes += b.totalMinutes;
      sourceBreakdown.platform_sync += b.bySource.platform_sync;
      sourceBreakdown.session_tracker += b.bySource.session_tracker;
      sourceBreakdown.manual += b.bySource.manual;
      sourceBreakdown.imported += b.bySource.imported;

      if (r.lastPlayedAt && (!lastPlayedAt || r.lastPlayedAt > lastPlayedAt)) {
        lastPlayedAt = r.lastPlayedAt;
      }
    }

    const sortedStatuses = [...records].sort(
      (a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]
    );
    const primaryStatus = sortedStatuses[0]!.status;

    const psAchs = db.achievements.filter(
      (a) => a.gameId === game.id && a.platformSlug === "psn"
    );
    const psTrophyProgress =
      psAchs.length > 0
        ? psAchs.reduce(
            (acc, a) => {
              const unlocked = uaByAch.get(a.id)?.unlocked ?? false;
              acc.total += 1;
              if (unlocked) {
                acc.earned += 1;
                if (a.trophyTier === "bronze") acc.bronze += 1;
                if (a.trophyTier === "silver") acc.silver += 1;
                if (a.trophyTier === "gold") acc.gold += 1;
                if (a.trophyTier === "platinum") acc.platinum += 1;
              }
              return acc;
            },
            { earned: 0, total: 0, bronze: 0, silver: 0, gold: 0, platinum: 0 }
          )
        : null;

    const xboxAchs = db.achievements.filter(
      (a) => a.gameId === game.id && a.platformSlug === "xbox"
    );
    const xboxAchievementProgress =
      xboxAchs.length > 0
        ? xboxAchs.reduce(
            (acc, a) => {
              const unlocked = uaByAch.get(a.id)?.unlocked ?? false;
              acc.total += 1;
              acc.gamerscoreTotal += a.gamerscore ?? 0;
              if (unlocked) {
                acc.unlocked += 1;
                acc.gamerscoreEarned += a.gamerscore ?? 0;
              }
              return acc;
            },
            { unlocked: 0, total: 0, gamerscoreEarned: 0, gamerscoreTotal: 0 }
          )
        : null;

    entries.push({
      game,
      records,
      totalPlaytimeMinutes,
      sourceBreakdown,
      lastPlayedAt,
      primaryStatus,
      review: reviewByGame.get(game.id) ?? null,
      psTrophyProgress,
      xboxAchievementProgress,
    });
  }

  return entries;
}

export function computeDashboardSummary(db: LocalDatabase) {
  const unified = buildUnifiedLibrary(db);
  const totalPlaytimeMinutes = unified.reduce((s, e) => s + e.totalPlaytimeMinutes, 0);
  const gamesPlayed = unified.filter((e) => e.totalPlaytimeMinutes > 0).length;
  const gamesCompleted = unified.filter((e) =>
    e.records.some((r) => r.status === "completed")
  ).length;

  const uaByAch = new Map(db.userAchievements.map((ua) => [ua.achievementId, ua]));
  const psTrophies = { bronze: 0, silver: 0, gold: 0, platinum: 0, total: 0, available: 0 };
  const xboxStats = { gamerscoreEarned: 0, gamerscoreTotal: 0, unlocked: 0, total: 0 };

  for (const a of db.achievements) {
    const unlocked = uaByAch.get(a.id)?.unlocked ?? false;
    if (a.platformSlug === "psn") {
      psTrophies.available += 1;
      if (unlocked) {
        psTrophies.total += 1;
        if (a.trophyTier === "bronze") psTrophies.bronze += 1;
        if (a.trophyTier === "silver") psTrophies.silver += 1;
        if (a.trophyTier === "gold") psTrophies.gold += 1;
        if (a.trophyTier === "platinum") psTrophies.platinum += 1;
      }
    } else {
      xboxStats.total += 1;
      xboxStats.gamerscoreTotal += a.gamerscore ?? 0;
      if (unlocked) {
        xboxStats.unlocked += 1;
        xboxStats.gamerscoreEarned += a.gamerscore ?? 0;
      }
    }
  }

  // OpenXBL's title-list endpoint exposes aggregate Gamerscore, not individual
  // achievement rows. Prefer those per-game aggregates when available; do not
  // fabricate achievement counts from a score total.
  const xboxScoreRows = db.userGames.filter(
    (row) => row.platformSlug === "xbox-series-x" || row.platformSlug === "xbox-one"
  );
  if (xboxScoreRows.some((row) => row.platformScoreEarned != null || row.platformScoreTotal != null)) {
    xboxStats.gamerscoreEarned = xboxScoreRows.reduce(
      (sum, row) => sum + (row.platformScoreEarned ?? 0), 0
    );
    xboxStats.gamerscoreTotal = xboxScoreRows.reduce(
      (sum, row) => sum + (row.platformScoreTotal ?? 0), 0
    );
  }

  // Platform family breakdown
  let psMinutes = 0;
  let xboxMinutes = 0;
  let otherMinutes = 0;
  const sourceTotals: Record<DataSource, number> = {
    platform_sync: 0,
    session_tracker: 0,
    manual: 0,
    imported: 0,
  };

  for (const r of db.userGames) {
    const b = getUserGamePlaytimeBreakdown(r);
    if (r.platformSlug === "ps5" || r.platformSlug === "ps4") psMinutes += b.totalMinutes;
    else if (r.platformSlug === "xbox-series-x" || r.platformSlug === "xbox-one")
      xboxMinutes += b.totalMinutes;
    else otherMinutes += b.totalMinutes;

    sourceTotals.platform_sync += b.bySource.platform_sync;
    sourceTotals.session_tracker += b.bySource.session_tracker;
    sourceTotals.manual += b.bySource.manual;
    sourceTotals.imported += b.bySource.imported;
  }

  // Last 7 days daily chart — canonical non-double-counted local calendar dates
  const dailyItems = buildDailyActivityItems(db);
  const today = new Date();
  const weeklyActivity = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - i));
    const key = localDateKey(d);
    const label = d.toLocaleDateString("en-US", { weekday: "short" });
    const dayItems = dailyItems.filter((item) => item.date === key);
    const ps = dayItems
      .filter((item) => item.platformSlug === "ps5" || item.platformSlug === "ps4")
      .reduce((sum, item) => sum + item.minutes, 0);
    const xbox = dayItems
      .filter((item) => item.platformSlug === "xbox-series-x" || item.platformSlug === "xbox-one")
      .reduce((sum, item) => sum + item.minutes, 0);
    const other = dayItems
      .filter(
        (item) =>
          item.platformSlug !== "ps5" &&
          item.platformSlug !== "ps4" &&
          item.platformSlug !== "xbox-series-x" &&
          item.platformSlug !== "xbox-one"
      )
      .reduce((sum, item) => sum + item.minutes, 0);
    return {
      date: key,
      label,
      psHours: Number((ps / 60).toFixed(1)),
      xboxHours: Number((xbox / 60).toFixed(1)),
      totalMinutes: Math.round(ps + xbox + other),
    };
  });

  // Last 28 days grouped into 4 weeks — canonical local calendar dates
  const monthlyActivity = Array.from({ length: 4 }, (_, w) => {
    const startDaysAgo = (3 - w) * 7 + 6;
    const endDaysAgo = (3 - w) * 7;
    let ps = 0;
    let xbox = 0;
    let other = 0;
    for (let i = startDaysAgo; i >= endDaysAgo; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = localDateKey(d);
      for (const item of dailyItems) {
        if (item.date !== key) continue;
        if (item.platformSlug === "ps5" || item.platformSlug === "ps4") ps += item.minutes;
        else if (item.platformSlug === "xbox-series-x" || item.platformSlug === "xbox-one")
          xbox += item.minutes;
        else other += item.minutes;
      }
    }
    return {
      label: w === 3 ? "This week" : `${3 - w}w ago`,
      psHours: Number((ps / 60).toFixed(1)),
      xboxHours: Number((xbox / 60).toFixed(1)),
      totalMinutes: Math.round(ps + xbox + other),
    };
  });

  const recentlyPlayed = [...unified]
    .filter((e) => e.lastPlayedAt)
    .sort((a, b) => (b.lastPlayedAt ?? "").localeCompare(a.lastPlayedAt ?? ""))
    .slice(0, 6);

  const mostPlayed = [...unified]
    .filter((e) => e.totalPlaytimeMinutes > 0)
    .sort((a, b) => b.totalPlaytimeMinutes - a.totalPlaytimeMinutes)
    .slice(0, 5);

  const gameById = new Map(db.games.map((g) => [g.id, g]));
  const achById = new Map(db.achievements.map((a) => [a.id, a]));

  const recentAchievements = [...db.userAchievements]
    .filter((ua) => ua.unlocked && ua.unlockedAt)
    .sort((a, b) =>
      (b.unlockedAt ?? "").localeCompare(a.unlockedAt ?? "")
    )
    .filter((ua) => {
      const achievement = achById.get(ua.achievementId);
      return achievement !== undefined && gameById.has(achievement.gameId);
    })
    .slice(0, 6)
    .map((ua) => {
      const ach = achById.get(ua.achievementId)!;
      const game = gameById.get(ach.gameId)!;

      return {
        id: ua.id,
        title: ach.title,
        description: ach.description,
        platformSlug: ach.platformSlug,
        trophyTier: ach.trophyTier,
        gamerscore: ach.gamerscore,
        rarityPercent: ach.rarityPercent,
        unlockedAt: ua.unlockedAt,
        gameTitle: game.title,
        gameId: game.id,
      };
    });


  return {
    totalPlaytimeMinutes,
    gamesPlayed,
    gamesCompleted,
    totalLibraryCount: unified.length,
    psTrophies,
    xboxStats,
    platformBreakdown: [
      { name: "PlayStation", slug: "ps5", minutes: psMinutes, hours: Number((psMinutes / 60).toFixed(1)), color: "#0052CC" },
      { name: "Xbox", slug: "xbox-series-x", minutes: xboxMinutes, hours: Number((xboxMinutes / 60).toFixed(1)), color: "#107C41" },
      ...(otherMinutes > 0
        ? [{ name: "Other", slug: "pc", minutes: otherMinutes, hours: Number((otherMinutes / 60).toFixed(1)), color: "#78716C" }]
        : []),
    ],
    sourceTotals,
    weeklyActivity,
    monthlyActivity,
    recentlyPlayed,
    mostPlayed,
    recentAchievements,
  };
}

export function buildLeaderboard(db: LocalDatabase): LeaderboardEntry[] {
  const month = localMonthKey();
  const currentMonthStart = `${month}-01`;
  const monthlyMinutes = Math.round(
    buildDailyActivityItems(db)
      .filter((item) => item.date >= currentMonthStart)
      .reduce((sum, item) => sum + item.minutes, 0)
  );
  const summary = computeDashboardSummary(db);

  const entries: LeaderboardEntry[] = [
    {
      userId: db.profile.id,
      username: db.profile.username,
      displayName: db.profile.displayName,
      avatarUrl: db.profile.avatarUrl,
      periodMonth: month,
      playtimeMinutes: monthlyMinutes,
      gamesCompleted: summary.gamesCompleted,
      psTrophiesUnlocked: summary.psTrophies.total,
      xboxGamerscoreGained: summary.xboxStats.gamerscoreEarned,
      verifiedOnly: summary.sourceTotals.platform_sync > 0,
      isCurrentUser: true,
    },
    ...db.friends
      .filter((f) => f.friendshipStatus === "accepted" && f.stats)
      .map((f) => ({
        userId: f.id,
        username: f.username,
        displayName: f.displayName,
        avatarUrl: f.avatarUrl,
        periodMonth: month,
        playtimeMinutes: f.stats!.monthlyMinutes,
        gamesCompleted: f.stats!.gamesCompleted,
        psTrophiesUnlocked:
          f.stats!.psTrophies.bronze +
          f.stats!.psTrophies.silver +
          f.stats!.psTrophies.gold +
          f.stats!.psTrophies.platinum,
        xboxGamerscoreGained: f.stats!.xboxGamerscore,
        verifiedOnly: false,
      })),
  ];

  return entries.sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
}

export function computeWrappedStats(db: LocalDatabase) {
  const summary = computeDashboardSummary(db);
  const unified = buildUnifiedLibrary(db);
  const mostPlayedGame = summary.mostPlayed[0] ?? null;

  const psMin = summary.platformBreakdown.find((p) => p.name === "PlayStation")?.minutes ?? 0;
  const xboxMin = summary.platformBreakdown.find((p) => p.name === "Xbox")?.minutes ?? 0;
  const mostPlayedPlatform =
    psMin >= xboxMin
      ? { name: "PlayStation 5", minutes: psMin, color: "#0052CC" }
      : { name: "Xbox Series X", minutes: xboxMin, color: "#107C41" };

  // Genre tally weighted by playtime
  const genreMinutes = new Map<string, number>();
  for (const e of unified) {
    if (e.totalPlaytimeMinutes <= 0) continue;
    for (const g of e.game.genres) {
      genreMinutes.set(g, (genreMinutes.get(g) ?? 0) + e.totalPlaytimeMinutes);
    }
  }
  const favoriteGenres = Array.from(genreMinutes.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([genre, minutes]) => ({ genre, hours: Number((minutes / 60).toFixed(1)) }));

  // Longest recorded session
  const gameById = new Map(db.games.map((g) => [g.id, g]));
  const longestSession = [...db.playSessions].sort(
    (a, b) => b.durationSeconds - a.durationSeconds
  )[0];

  // Most active month from canonical daily activity (non-double-counted)
  const monthMinutes = new Map<string, number>();
  for (const item of buildDailyActivityItems(db)) {
    const m = item.date.slice(0, 7);
    monthMinutes.set(m, (monthMinutes.get(m) ?? 0) + item.minutes);
  }
  const topMonthEntry = Array.from(monthMinutes.entries()).sort((a, b) => b[1] - a[1])[0];
  const mostActiveMonth = topMonthEntry
    ? {
        month: new Date(`${topMonthEntry[0]}-15T12:00:00`).toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
        }),
        hours: Number((topMonthEntry[1] / 60).toFixed(1)),
      }
    : { month: "Not enough data", hours: 0 };

  return {
    year: new Date().getFullYear(),
    playerName: db.profile.displayName,
    totalHours: Number((summary.totalPlaytimeMinutes / 60).toFixed(1)),
    totalGamesPlayed: summary.gamesPlayed,
    gamesCompleted: summary.gamesCompleted,
    psTrophiesTotal: summary.psTrophies.total,
    psPlatinums: summary.psTrophies.platinum,
    xboxGamerscore: summary.xboxStats.gamerscoreEarned,
    mostPlayedGame: mostPlayedGame
      ? {
          title: mostPlayedGame.game.title,
          coverUrl: mostPlayedGame.game.coverUrl,
          hours: Number((mostPlayedGame.totalPlaytimeMinutes / 60).toFixed(1)),
          developer: mostPlayedGame.game.developer,
        }
      : null,
    mostPlayedPlatform,
    favoriteGenres,
    mostActiveMonth,
    longestSession: longestSession
      ? {
          gameTitle: gameById.get(longestSession.gameId)?.title ?? "Unknown",
          minutes: Math.round(longestSession.durationSeconds / 60),
          notes: longestSession.notes,
        }
      : null,
    hasEstimatedData:
      summary.sourceTotals.manual > 0 || summary.sourceTotals.imported > 0,
  };
}
