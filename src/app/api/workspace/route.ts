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
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Game, Platform, UserGame } from "@/types/gamevault";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createSupabaseServerClient();

  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const user = authData.user;
    if (authError || !user) {
      return NextResponse.json({ error: "Please sign in to access your GameVault." }, { status: 401 });
    }

    const [profileResult, preferencesResult, platformsResult, gamesResult, userGamesResult] = await Promise.all([
      supabase.from("profiles").select("id, username, display_name, avatar_url, bio, visibility, created_at").eq("id", user.id).single(),
      supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("platforms").select("id, slug, name, short_name, manufacturer, accent_color, igdb_platform_id").order("name"),
      supabase.from("games").select("id, slug, title, summary, cover_url, hero_url, genres, developer, publisher, release_date, estimated_hours, platform_slugs, metadata_source"),
      supabase.from("user_games").select("id, user_id, game_id, platform_id, status, synced_playtime_minutes, session_playtime_minutes, manual_playtime_minutes, imported_playtime_minutes, primary_source, last_played_at, completed_at, personal_rating, priority, notes, play_count, is_playtime_incomplete, created_at, updated_at").eq("user_id", user.id),
    ]);

    if (profileResult.error || !profileResult.data) {
      return NextResponse.json({ error: "Your GameVault profile is missing. Sign out and sign in again." }, { status: 409 });
    }
    const failedQuery = [preferencesResult, platformsResult, gamesResult, userGamesResult].find((result) => result.error);
    if (failedQuery?.error) {
      return NextResponse.json({ error: "Could not load your Supabase workspace. Check that the database migration and seed have been applied." }, { status: 500 });
    }

    const platformRows = platformsResult.data ?? [];
    const platformSlugById = new Map(platformRows.map((platform) => [platform.id, platform.slug]));
    const base = readDb();
    const db = {
      ...base,
      profile: {
        id: profileResult.data.id,
        username: profileResult.data.username,
        displayName: profileResult.data.display_name,
        email: user.email,
        avatarUrl: profileResult.data.avatar_url,
        bio: profileResult.data.bio,
        visibility: profileResult.data.visibility,
        createdAt: profileResult.data.created_at,
      },
      preferences: preferencesResult.data ? {
        userId: user.id,
        theme: preferencesResult.data.theme,
        defaultPlatformSlug: preferencesResult.data.default_platform_slug,
        showPlaytimePublicly: preferencesResult.data.show_playtime_publicly,
        showAchievementsPublicly: preferencesResult.data.show_achievements_publicly,
        showActivityPublicly: preferencesResult.data.show_activity_publicly,
        notifyFriendRequests: preferencesResult.data.notify_friend_requests,
        notifySyncErrors: preferencesResult.data.notify_sync_errors,
        notifyAchievements: preferencesResult.data.notify_achievements,
        notifyWeeklyDigest: preferencesResult.data.notify_weekly_digest,
      } : base.preferences,
      platforms: platformRows.map((platform): Platform => ({
        id: platform.id,
        slug: platform.slug,
        name: platform.name,
        shortName: platform.short_name,
        manufacturer: platform.manufacturer,
        accentColor: platform.accent_color,
        igdbPlatformId: platform.igdb_platform_id,
      })),
      games: (gamesResult.data ?? []).map((game): Game => ({
        id: game.id,
        slug: game.slug,
        title: game.title,
        summary: game.summary,
        coverUrl: game.cover_url,
        heroUrl: game.hero_url,
        genres: game.genres ?? [],
        developer: game.developer,
        publisher: game.publisher,
        releaseDate: game.release_date,
        estimatedHours: game.estimated_hours,
        platformSlugs: game.platform_slugs ?? [],
        metadataSource: game.metadata_source,
      })),
      userGames: (userGamesResult.data ?? []).flatMap((record): UserGame[] => {
        const platformSlug = platformSlugById.get(record.platform_id);
        if (!platformSlug) return [];
        return [{
          id: record.id,
          userId: record.user_id,
          gameId: record.game_id,
          platformSlug: platformSlug as UserGame["platformSlug"],
          status: record.status,
          syncedPlaytimeMinutes: record.synced_playtime_minutes,
          sessionPlaytimeMinutes: record.session_playtime_minutes,
          manualPlaytimeMinutes: record.manual_playtime_minutes,
          importedPlaytimeMinutes: record.imported_playtime_minutes,
          primarySource: record.primary_source,
          lastPlayedAt: record.last_played_at,
          completedAt: record.completed_at,
          personalRating: record.personal_rating,
          priority: record.priority,
          notes: record.notes,
          playCount: record.play_count,
          isPlaytimeIncomplete: record.is_playtime_incomplete,
          createdAt: record.created_at,
          updatedAt: record.updated_at,
        }];
      }),
      // Keep the other feature collections on their existing local/demo path for now.
      // This migration deliberately moves only the library's master games and user records.
    };

    const response = {
      meta: {
        mode: "supabase" as const,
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
      playSessions: [...db.playSessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
      playtimeSnapshots: db.playtimeSnapshots,
      achievements: db.achievements,
      userAchievements: db.userAchievements,
      reviews: db.reviews,
      friends: db.friends,
      notifications: db.notifications,
      syncJobs: [...db.syncJobs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
      syncLogs: db.syncLogs,
      summary: computeDashboardSummary(db),
      leaderboard: buildLeaderboard(db),
      wrapped: computeWrappedStats(db),
    };
    return NextResponse.json(response);
  }

  // Local development mode only. Production Netlify deployments must use Supabase.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Supabase is not configured for this deployment." }, { status: 503 });
  }

  const db = readDb();
  return NextResponse.json({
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
    playSessions: [...db.playSessions].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    playtimeSnapshots: db.playtimeSnapshots,
    achievements: db.achievements,
    userAchievements: db.userAchievements,
    reviews: db.reviews,
    friends: db.friends,
    notifications: db.notifications,
    syncJobs: [...db.syncJobs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    syncLogs: db.syncLogs,
    summary: computeDashboardSummary(db),
    leaderboard: buildLeaderboard(db),
    wrapped: computeWrappedStats(db),
  });
}
