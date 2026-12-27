import { NextResponse } from "next/server";
import { readDb } from "@/lib/data/store";
import {
  buildLeaderboard,
  buildUnifiedLibrary,
  computeDashboardSummary,
  computeWrappedStats,
} from "@/lib/data/selectors";
import { isIgdbConfigured } from "@/lib/integrations/igdb";
import { isOpenXblConfigured } from "@/lib/integrations/xbox";
import { getEnvMode } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = readDb();
  const response = {
    meta: {
      mode: getEnvMode(),
      igdbConfigured: isIgdbConfigured(),
      psnAvailable: true,
      openXblConfigured: isOpenXblConfigured(),
    },
    profile: db.profile,
    preferences: db.preferences,
    platforms: db.platforms,
    connectedAccounts: db.connectedAccounts,
    games: db.games,
    userGames: db.userGames,
    unifiedLibrary: buildUnifiedLibrary(db),
    playSessions: [...db.playSessions].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    ),
    playtimeSnapshots: db.playtimeSnapshots,
    achievements: db.achievements,
    userAchievements: db.userAchievements,
    reviews: db.reviews,
    friends: db.friends,
    notifications: db.notifications,
    syncJobs: [...db.syncJobs].sort((a, b) =>
      b.startedAt.localeCompare(a.startedAt)
    ),
    syncLogs: db.syncLogs,
    summary: computeDashboardSummary(db),
    leaderboard: buildLeaderboard(db),
    wrapped: computeWrappedStats(db),
  };

  return NextResponse.json(response);
}
