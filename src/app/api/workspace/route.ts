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
import { recoverStaleSyncJobs } from "@/lib/sync/jobs";
import { getEnvMode, localMonthKey } from "@/lib/utils";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchAllPages } from "@/lib/supabase/paginate";
import type {
  Achievement,
  FriendProfileSummary,
  Game,
  Platform,
  PlaySession,
  PlaytimeSnapshot,
  ProfileVisibility,
  Review,
  SyncJob,
  SyncLog,
  NotificationItem,
  UserGame,
  UserAchievement,
  ConnectedAccountSafe,
} from "@/types/gamevault";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createSupabaseServerClient();

  if (supabase) {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    const user = authData.user;

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please sign in to access your GameVault." },
        { status: 401 }
      );
    }

    const [
      profileResult,
      preferencesResult,
      platformsResult,
      gamesResult,
      userGamesResult,
      connectedAccountsResult,
    ] = await Promise.all([
      supabase
        .from("profiles")
        .select(
          "id, username, display_name, avatar_url, bio, visibility, created_at"
        )
        .eq("id", user.id)
        .single(),

      supabase
        .from("user_preferences")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle(),

      supabase
        .from("platforms")
        .select(
          "id, slug, name, short_name, manufacturer, accent_color, igdb_platform_id"
        )
        .order("name"),

      supabase
        .from("games")
        .select(
          "id, slug, title, summary, cover_url, hero_url, genres, developer, publisher, release_date, estimated_hours, platform_slugs, metadata_source, storyline, screenshots, themes, game_modes, player_perspectives, age_ratings, franchise, collection, platform_names, igdb_rating, igdb_rating_count, igdb_aggregated_rating, igdb_aggregated_rating_count, metadata_fetched_at"
        ),

      supabase
        .from("user_games")
        .select(
          "id, user_id, game_id, platform_id, status, synced_playtime_minutes, session_playtime_minutes, manual_playtime_minutes, imported_playtime_minutes, primary_source, last_played_at, completed_at, personal_rating, priority, notes, play_count, is_playtime_incomplete, created_at, updated_at"
        )
        .eq("user_id", user.id),

      supabase
        .from("connected_accounts")
        .select(
          "id, user_id, platform_slug, external_account_id, external_username, avatar_url, status, is_official_api, provider_label, capabilities, last_synced_at, last_error, metadata"
        )
        .eq("user_id", user.id),
    ]);

    if (profileResult.error || !profileResult.data) {
      return NextResponse.json(
        {
          error:
            "Your GameVault profile is missing. Sign out and sign in again.",
        },
        { status: 409 }
      );
    }

    const failedQuery = [
      preferencesResult,
      platformsResult,
      gamesResult,
      userGamesResult,
      connectedAccountsResult,
    ].find((result) => result.error);

    if (failedQuery?.error) {
      console.error("Workspace query failed:", failedQuery.error);

      return NextResponse.json(
        {
          error:
            "Could not load your Supabase workspace. Check that the database migration and seed have been applied.",
        },
        { status: 500 }
      );
    }

    // Recover genuinely abandoned running sync jobs before loading workspace.
    const admin = createSupabaseAdminClient();
    await recoverStaleSyncJobs(admin, user.id);

    // Load achievements and user_achievements across ALL PostgREST pages.
    // Supabase defaults max_rows = 1000, which previously truncated combined
    // PSN + Xbox achievements right at 1,000 rows (e.g. 971 PSN + 29 Xbox).
    const gameIds = (gamesResult.data ?? []).map((game) => game.id);
    const gameIdSet = new Set(gameIds);

    const [
      achievementsResult,
      userAchievementsResult,
      playSessionsResult,
      playtimeSnapshotsResult,
      reviewsResult,
      syncJobsResult,
      syncLogsResult,
      notificationsResult,
    ] = await Promise.all([
      gameIds.length > 0
        ? fetchAllPages((from, to) =>
            supabase
              .from("achievements")
              .select(
                "id, game_id, platform_slug, external_id, trophy_group_id, title, description, icon_url, trophy_tier, gamerscore, rarity_percent, is_hidden"
              )
              .order("id", { ascending: true })
              .range(from, to)
          ).then((res) => ({
            data: res.data.filter((row) => gameIdSet.has(row.game_id)),
            error: res.error,
          }))
        : Promise.resolve({ data: [], error: null }),

      fetchAllPages((from, to) =>
        supabase
          .from("user_achievements")
          .select(
            "id, user_id, achievement_id, user_game_id, unlocked, unlocked_at, progress_percent, source"
          )
          .eq("user_id", user.id)
          .order("id", { ascending: true })
          .range(from, to)
      ),

      supabase
        .from("play_sessions")
        .select(
          "id, user_id, user_game_id, game_id, platform_id, started_at, ended_at, duration_seconds, paused_seconds, state, notes, source"
        )
        .eq("user_id", user.id)
        .order("started_at", { ascending: false })
        .limit(200),

      supabase
        .from("playtime_snapshots")
        .select(
          "id, user_id, user_game_id, platform_id, snapshot_date, total_minutes, delta_minutes, source"
        )
        .eq("user_id", user.id)
        .order("snapshot_date", { ascending: false })
        .limit(500),

      supabase
        .from("reviews")
        .select(
          "id, user_id, game_id, rating, headline, body, contains_spoilers, is_public, updated_at"
        )
        .eq("user_id", user.id),

      supabase
        .from("sync_jobs")
        .select(
          "id, user_id, platform_slug, mode, status, items_processed, items_created, items_updated, error_message, started_at, finished_at"
        )
        .eq("user_id", user.id)
        .order("started_at", { ascending: false })
        .limit(50),

      supabase
        .from("sync_logs")
        .select("id, sync_job_id, level, message, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(200),

      supabase
        .from("notifications")
        .select("id, type, title, message, is_read, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

    const achievementQueryError =
      achievementsResult.error || userAchievementsResult.error;

    if (achievementQueryError) {
      console.error(
        "Achievement workspace query failed:",
        achievementQueryError
      );

      return NextResponse.json(
        {
          error:
            "Could not load your achievements from Supabase.",
        },
        { status: 500 }
      );
    }

    const platformRows = platformsResult.data ?? [];

    const platformSlugById = new Map(
      platformRows.map((platform) => [platform.id, platform.slug])
    );

    // Keep local store only as fallback defaults; friends come from Supabase.
    const base = readDb();

    // Load friends from Supabase friendships table
    const { data: friendships } = await admin
      .from("friendships")
      .select(
        "id, requester_id, addressee_id, status, requester:profiles!friendships_requester_id_fkey(id, username, display_name, avatar_url, visibility), addressee:profiles!friendships_addressee_id_fkey(id, username, display_name, avatar_url, visibility)"
      )
      .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`);

    type JoinedProfile = {
      id: string;
      username: string;
      display_name: string;
      avatar_url: string | null;
      visibility: string;
    };

    type FriendshipRow = {
      id: string;
      requester_id: string;
      addressee_id: string;
      status: string;
      requester: JoinedProfile | JoinedProfile[] | null;
      addressee: JoinedProfile | JoinedProfile[] | null;
    };

    const unwrapProfile = (
      val: JoinedProfile | JoinedProfile[] | null | undefined
    ): JoinedProfile | undefined => {
      if (!val) return undefined;
      return Array.isArray(val) ? val[0] : val;
    };

    const rawFriends: FriendProfileSummary[] = ((friendships ?? []) as FriendshipRow[]).flatMap((row) => {
      const isSender = row.requester_id === user.id;
      const other = unwrapProfile(isSender ? row.addressee : row.requester);

      if (!other) return [];

      let friendshipStatus: FriendProfileSummary["friendshipStatus"];
      if (row.status === "accepted") friendshipStatus = "accepted";
      else if (row.status === "declined") friendshipStatus = "declined";
      else if (row.status === "blocked") friendshipStatus = "blocked";
      else if (isSender) friendshipStatus = "pending";
      else friendshipStatus = "incoming";

      const f: FriendProfileSummary = {
        id: other.id,
        username: other.username,
        displayName: other.display_name,
        avatarUrl: other.avatar_url,
        visibility: other.visibility as ProfileVisibility,
        friendshipId: row.id,
        friendshipStatus,
      };
      return [f];
    });

    // Aggregate leaderboard stats for accepted friends respecting visibility
    // and privacy preferences.
    const acceptedFriendIds = rawFriends
      .filter((f) => f.friendshipStatus === "accepted" && f.visibility !== "private")
      .map((f) => f.id);

    const friendStatsById = new Map<string, NonNullable<FriendProfileSummary["stats"]>>();
    if (acceptedFriendIds.length > 0) {
      const monthStart = `${localMonthKey()}-01`;
      const [fPrefsRes, fGamesRes, fSnapsRes, fSessionsRes, fAchsRes] = await Promise.all([
        admin
          .from("user_preferences")
          .select("user_id, show_playtime_publicly, show_achievements_publicly")
          .in("user_id", acceptedFriendIds),
        admin
          .from("user_games")
          .select(
            "user_id, status, synced_playtime_minutes, session_playtime_minutes, manual_playtime_minutes, imported_playtime_minutes"
          )
          .in("user_id", acceptedFriendIds),
        admin
          .from("playtime_snapshots")
          .select("user_id, snapshot_date, delta_minutes, source")
          .in("user_id", acceptedFriendIds)
          .gte("snapshot_date", monthStart),
        admin
          .from("play_sessions")
          .select("user_id, started_at, duration_seconds")
          .in("user_id", acceptedFriendIds)
          .gte("started_at", `${monthStart}T00:00:00.000Z`),
        admin
          .from("user_achievements")
          .select("user_id, unlocked, achievement:achievements(platform_slug, trophy_tier, gamerscore)")
          .in("user_id", acceptedFriendIds)
          .eq("unlocked", true),
      ]);

      const prefsByFriend = new Map(
        (fPrefsRes.data ?? []).map((p) => [p.user_id as string, p])
      );

      for (const friendId of acceptedFriendIds) {
        const pref = prefsByFriend.get(friendId);
        const showPlaytime = pref?.show_playtime_publicly ?? true;
        const showAchievements = pref?.show_achievements_publicly ?? true;

        let totalPlaytimeMinutes = 0;
        let gamesCompleted = 0;
        let monthlyMinutes = 0;
        const psTrophies = { bronze: 0, silver: 0, gold: 0, platinum: 0 };
        let xboxGamerscore = 0;

        for (const ug of fGamesRes.data ?? []) {
          if (ug.user_id !== friendId) continue;
          if (ug.status === "completed") gamesCompleted += 1;
          if (showPlaytime) {
            totalPlaytimeMinutes +=
              (ug.synced_playtime_minutes ?? 0) +
              (ug.session_playtime_minutes ?? 0) +
              (ug.manual_playtime_minutes ?? 0) +
              (ug.imported_playtime_minutes ?? 0);
          }
        }

        if (showPlaytime) {
          for (const ses of fSessionsRes.data ?? []) {
            if (ses.user_id !== friendId) continue;
            monthlyMinutes += Math.max(0, (ses.duration_seconds ?? 0) / 60);
          }
          for (const snap of fSnapsRes.data ?? []) {
            if (snap.user_id !== friendId) continue;
            if (snap.source === "platform_sync" || snap.source === "imported") {
              monthlyMinutes += Math.max(0, snap.delta_minutes ?? 0);
            }
          }
        }

        if (showAchievements) {
          for (const ua of fAchsRes.data ?? []) {
            if (ua.user_id !== friendId) continue;
            const rawAch = ua.achievement as
              | { platform_slug?: string; trophy_tier?: string | null; gamerscore?: number | null }
              | Array<{ platform_slug?: string; trophy_tier?: string | null; gamerscore?: number | null }>
              | null;
            const ach = Array.isArray(rawAch) ? rawAch[0] : rawAch;
            if (!ach) continue;
            if (ach.platform_slug === "psn") {
              if (ach.trophy_tier === "bronze") psTrophies.bronze += 1;
              else if (ach.trophy_tier === "silver") psTrophies.silver += 1;
              else if (ach.trophy_tier === "gold") psTrophies.gold += 1;
              else if (ach.trophy_tier === "platinum") psTrophies.platinum += 1;
            } else if (ach.platform_slug === "xbox") {
              xboxGamerscore += ach.gamerscore ?? 0;
            }
          }
        }

        friendStatsById.set(friendId, {
          totalPlaytimeMinutes: Math.round(totalPlaytimeMinutes),
          gamesCompleted,
          psTrophies,
          xboxGamerscore,
          monthlyMinutes: Math.round(monthlyMinutes),
        });
      }
    }

    const friends: FriendProfileSummary[] = rawFriends.map((f) => {
      const stats = friendStatsById.get(f.id);
      return stats ? { ...f, stats } : f;
    });

    const connectedAccounts: ConnectedAccountSafe[] = (
      connectedAccountsResult.data ?? []
    ).map((row) => ({
      id: row.id,
      userId: row.user_id,
      platformSlug: row.platform_slug,
      externalAccountId: row.external_account_id,
      externalUsername: row.external_username,
      avatarUrl: row.avatar_url,
      status: row.status,
      isOfficialApi: row.is_official_api,
      providerLabel: row.provider_label,
      capabilities: row.capabilities,
      lastSyncedAt: row.last_synced_at,
      lastError: row.last_error,
      metadata: row.metadata,
    }));

    const achievements: Achievement[] = (
      achievementsResult.data ?? []
    ).map((row) => ({
      id: row.id,
      gameId: row.game_id,
      platformSlug: row.platform_slug as Achievement["platformSlug"],
      externalId: row.external_id,
      trophyGroupId: row.trophy_group_id,
      title: row.title,
      description: row.description,
      iconUrl: row.icon_url,
      trophyTier: row.trophy_tier,
      gamerscore: row.gamerscore,
      rarityPercent: row.rarity_percent,
      isHidden: row.is_hidden,
    }));

    const userAchievements: UserAchievement[] = (
      userAchievementsResult.data ?? []
    ).map((row) => ({
      id: row.id,
      userId: row.user_id,
      achievementId: row.achievement_id,
      userGameId: row.user_game_id,
      unlocked: row.unlocked,
      unlockedAt: row.unlocked_at,
      progressPercent: row.progress_percent,
      source: row.source,
    }));

    const playSessions: PlaySession[] = (playSessionsResult.data ?? []).map((row) => {
      const platformSlug = platformSlugById.get(row.platform_id) ?? "ps5";
      return {
        id: row.id,
        userId: row.user_id,
        userGameId: row.user_game_id,
        gameId: row.game_id,
        platformSlug: platformSlug as PlaySession["platformSlug"],
        startedAt: row.started_at,
        endedAt: row.ended_at,
        durationSeconds: row.duration_seconds,
        pausedSeconds: row.paused_seconds,
        state: row.state as PlaySession["state"],
        notes: row.notes,
        source: row.source as PlaySession["source"],
      };
    });

    const playtimeSnapshots: PlaytimeSnapshot[] = (playtimeSnapshotsResult.data ?? []).map((row) => {
      const platformSlug = platformSlugById.get(row.platform_id) ?? "ps5";
      return {
        id: row.id,
        userId: row.user_id,
        userGameId: row.user_game_id,
        platformSlug: platformSlug as PlaytimeSnapshot["platformSlug"],
        snapshotDate: row.snapshot_date,
        totalMinutes: row.total_minutes,
        deltaMinutes: row.delta_minutes,
        source: row.source as PlaytimeSnapshot["source"],
      };
    });

    const reviews: Review[] = (reviewsResult.data ?? []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      gameId: row.game_id,
      rating: row.rating,
      headline: row.headline,
      body: row.body,
      containsSpoilers: row.contains_spoilers,
      isPublic: row.is_public,
      updatedAt: row.updated_at,
    }));

    const syncJobs: SyncJob[] = (syncJobsResult.data ?? []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      platformSlug: row.platform_slug as SyncJob["platformSlug"],
      mode: row.mode as SyncJob["mode"],
      status: row.status as SyncJob["status"],
      itemsProcessed: row.items_processed,
      itemsCreated: row.items_created,
      itemsUpdated: row.items_updated,
      errorMessage: row.error_message,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    }));

    const syncLogs: SyncLog[] = (syncLogsResult.data ?? []).map((row) => ({
      id: row.id,
      syncJobId: row.sync_job_id,
      level: row.level as SyncLog["level"],
      message: row.message,
      createdAt: row.created_at,
    }));

    const notifications: NotificationItem[] = (notificationsResult.data ?? []).map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      message: row.message,
      isRead: row.is_read,
      createdAt: row.created_at,
    }));

    const db = {
      // Static seed data only used for local demo fallback.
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

      preferences: preferencesResult.data
        ? {
            userId: user.id,
            theme: preferencesResult.data.theme,
            defaultPlatformSlug:
              preferencesResult.data.default_platform_slug,
            showPlaytimePublicly:
              preferencesResult.data.show_playtime_publicly,
            showAchievementsPublicly:
              preferencesResult.data.show_achievements_publicly,
            showActivityPublicly:
              preferencesResult.data.show_activity_publicly,
            notifyFriendRequests:
              preferencesResult.data.notify_friend_requests,
            notifySyncErrors:
              preferencesResult.data.notify_sync_errors,
            notifyAchievements:
              preferencesResult.data.notify_achievements,
            notifyWeeklyDigest:
              preferencesResult.data.notify_weekly_digest,
          }
        : base.preferences,

      platforms: platformRows.map(
        (platform): Platform => ({
          id: platform.id,
          slug: platform.slug,
          name: platform.name,
          shortName: platform.short_name,
          manufacturer: platform.manufacturer,
          accentColor: platform.accent_color,
          igdbPlatformId: platform.igdb_platform_id,
        })
      ),

      games: (gamesResult.data ?? []).map(
        (game): Game => ({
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
          storyline: game.storyline ?? null,
          screenshots: game.screenshots ?? [],
          themes: game.themes ?? [],
          gameModes: game.game_modes ?? [],
          playerPerspectives: game.player_perspectives ?? [],
          ageRatings: game.age_ratings ?? [],
          franchise: game.franchise ?? null,
          collection: game.collection ?? null,
          platformNames: game.platform_names ?? [],
          igdbRating: game.igdb_rating ?? null,
          igdbRatingCount: game.igdb_rating_count ?? null,
          igdbAggregatedRating: game.igdb_aggregated_rating ?? null,
          igdbAggregatedRatingCount: game.igdb_aggregated_rating_count ?? null,
          metadataFetchedAt: game.metadata_fetched_at ?? null,
        })
      ),

      userGames: (userGamesResult.data ?? []).flatMap(
        (record): UserGame[] => {
          const platformSlug = platformSlugById.get(record.platform_id);

          if (!platformSlug) return [];

          return [
            {
              id: record.id,
              userId: record.user_id,
              gameId: record.game_id,
              platformSlug:
                platformSlug as UserGame["platformSlug"],
              status: record.status,
              syncedPlaytimeMinutes:
                record.synced_playtime_minutes,
              sessionPlaytimeMinutes:
                record.session_playtime_minutes,
              manualPlaytimeMinutes:
                record.manual_playtime_minutes,
              importedPlaytimeMinutes:
                record.imported_playtime_minutes,
              primarySource: record.primary_source,
              lastPlayedAt: record.last_played_at,
              completedAt: record.completed_at,
              personalRating: record.personal_rating,
              priority: record.priority,
              notes: record.notes,
              playCount: record.play_count,
              isPlaytimeIncomplete:
                record.is_playtime_incomplete,
              createdAt: record.created_at,
              updatedAt: record.updated_at,
            },
          ];
        }
      ),

      // Achievements now come directly from Supabase.
      achievements,
      userAchievements,

      // Use actual Supabase connection records.
      // Never use demo/local connected-account records here.
      connectedAccounts,

      // Sessions and snapshots from Supabase (not local store).
      playSessions,
      playtimeSnapshots,
      reviews,
      syncJobs,
      syncLogs,
      notifications,
      // Friends now come from Supabase friendships table.
      friends,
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
      playSessions: db.playSessions,
      playtimeSnapshots: db.playtimeSnapshots,
      achievements: db.achievements,
      userAchievements: db.userAchievements,
      reviews: db.reviews,
      friends: db.friends,
      notifications: db.notifications,
      syncJobs: db.syncJobs,
      syncLogs: db.syncLogs,
      summary: computeDashboardSummary(db),
      leaderboard: buildLeaderboard(db),
      wrapped: computeWrappedStats(db),
    };

    return NextResponse.json(response);
  }

  // Local development mode only.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Supabase is not configured for this deployment." },
      { status: 503 }
    );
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
  });
}