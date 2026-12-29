
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  syncPsnAccountData,
  type PsnStoredCredentials,
} from "@/lib/integrations/psn";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import {
  findActiveSyncJob,
  recoverStaleSyncJobs,
  resolveRequestTimeZone,
} from "@/lib/sync/jobs";
import { localDateKey, slugify } from "@/lib/utils";

export const maxDuration = 60;

export async function POST(req: Request) {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return NextResponse.json(
      { error: "Authentication service is unavailable." },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const timeZone = resolveRequestTimeZone(req);

  let jobId: string | null = null;
  let processedCount = 0;
  let created = 0;
  let updated = 0;

  try {
    // Load this user's PSN connection and encrypted credentials.
    const { data: connection, error: connectionError } = await admin
      .from("connected_accounts")
      .select(
        "id, encrypted_credentials, external_account_id, external_username"
      )
      .eq("user_id", user.id)
      .eq("platform_slug", "psn")
      .eq("status", "connected")
      .maybeSingle();

    if (connectionError) throw connectionError;

    if (!connection?.encrypted_credentials) {
      return NextResponse.json(
        { error: "PlayStation Network is not connected. Connect it in Settings first." },
        { status: 400 }
      );
    }

    const credentials = JSON.parse(
      decryptSecret(connection.encrypted_credentials)
    ) as PsnStoredCredentials;

    if (!credentials.onlineId) {
      return NextResponse.json(
        {
          error:
            "PSN Online ID is missing. Disconnect and reconnect your PlayStation account.",
        },
        { status: 400 }
      );
    }

    // Recover any abandoned running jobs before checking for active duplicates.
    await recoverStaleSyncJobs(admin, user.id, "psn");

    const activeJob = await findActiveSyncJob(admin, user.id, "psn");
    if (activeJob) {
      return NextResponse.json(
        {
          error: "A PSN sync is already running. Please wait for it to finish.",
          job: activeJob,
        },
        { status: 409 }
      );
    }

    // Create a persistent sync job.
    const { data: job, error: jobError } = await admin
      .from("sync_jobs")
      .insert({
        user_id: user.id,
        connected_account_id: connection.id,
        platform_slug: "psn",
        mode: "manual",
        status: "running",
        started_at: now,
      })
      .select("id")
      .single();

    if (jobError || !job) throw jobError ?? new Error("Could not create sync job.");

    jobId = job.id;

    const payload = await syncPsnAccountData(credentials);

    // Persist refreshed credentials without losing the Online ID.
    if (payload.refreshedTokens?.refreshToken) {
      const encryptedCredentials = encryptSecret(
        JSON.stringify({
          npsso: credentials.npsso,
          refreshToken: payload.refreshedTokens.refreshToken,
          onlineId: credentials.onlineId,
        })
      );

      const { error } = await admin
        .from("connected_accounts")
        .update({ encrypted_credentials: encryptedCredentials })
        .eq("user_id", user.id)
        .eq("platform_slug", "psn");

      if (error) throw error;
    }

    // Load platform UUIDs required by user_games and playtime_snapshots.
    const { data: platforms, error: platformsError } = await admin
      .from("platforms")
      .select("id, slug")
      .in("slug", ["ps5", "ps4"]);

    if (platformsError) throw platformsError;

    const platformIds = new Map(
      (platforms ?? []).map((platform) => [platform.slug, platform.id])
    );

    const gameIdsByTitle = new Map<string, string>();
    const userGameIds = new Map<string, string>();
    const snapshotDate = localDateKey(new Date(), timeZone);

    // Sync games and user game records.
    for (const syncedGame of payload.games) {
      const platformId = platformIds.get(syncedGame.platformSlug);

      if (!platformId) {
        throw new Error(
          `Platform ${syncedGame.platformSlug} is missing from the platforms table.`
        );
      }

      const slug = slugify(syncedGame.name);
      const normalizedTitle = syncedGame.name.toLowerCase().trim();

      const { data: existingGame, error: gameLookupError } = await admin
        .from("games")
        .select("id, platform_slugs")
        .eq("slug", slug)
        .maybeSingle();

      if (gameLookupError) throw gameLookupError;

      let gameId: string;

      if (existingGame) {
        const platformSlugs = Array.from(
          new Set([
            ...(existingGame.platform_slugs ?? []),
            syncedGame.platformSlug,
          ])
        );

        const { error } = await admin
          .from("games")
          .update({ platform_slugs: platformSlugs })
          .eq("id", existingGame.id);

        if (error) throw error;
        gameId = existingGame.id;
      } else {
        const { data: newGame, error } = await admin
          .from("games")
          .insert({
            slug,
            title: syncedGame.name,
            summary: null,
            cover_url: syncedGame.coverUrl,
            hero_url: syncedGame.coverUrl,
            genres: ["PlayStation"],
            platform_slugs: [syncedGame.platformSlug],
            metadata_source: "psn",
          })
          .select("id")
          .single();

        if (error || !newGame) {
          throw error ?? new Error(`Could not create game: ${syncedGame.name}`);
        }

        gameId = newGame.id;
      }

      gameIdsByTitle.set(
        `${syncedGame.titleId}:${syncedGame.platformSlug}`,
        gameId
      );

      const { data: existingUserGame, error: userGameLookupError } =
        await admin
          .from("user_games")
          .select("id, synced_playtime_minutes, last_played_at")
          .eq("user_id", user.id)
          .eq("game_id", gameId)
          .eq("platform_id", platformId)
          .maybeSingle();

      if (userGameLookupError) throw userGameLookupError;

      const previousMinutes =
        existingUserGame?.synced_playtime_minutes ?? 0;

      const nextMinutes = Math.max(
        previousMinutes,
        syncedGame.playtimeMinutes
      );

      let userGameId: string;

      if (existingUserGame) {
        const { error } = await admin
          .from("user_games")
          .update({
            synced_playtime_minutes: nextMinutes,
            primary_source: "platform_sync",
            last_played_at:
              syncedGame.lastPlayedAt ?? existingUserGame.last_played_at ?? null,
            play_count: syncedGame.playCount,
            is_playtime_incomplete: syncedGame.playtimeMinutes === 0,
            updated_at: now,
          })
          .eq("id", existingUserGame.id)
          .eq("user_id", user.id);

        if (error) throw error;

        userGameId = existingUserGame.id;
        updated += 1;

        // Record only newly observed playtime using the resolved user timezone.
        if (nextMinutes > previousMinutes) {
          const { data: snapshot, error: snapshotLookupError } = await admin
            .from("playtime_snapshots")
            .select("id, total_minutes, delta_minutes")
            .eq("user_game_id", userGameId)
            .eq("snapshot_date", snapshotDate)
            .eq("source", "platform_sync")
            .maybeSingle();

          if (snapshotLookupError) throw snapshotLookupError;

          if (snapshot) {
            const { error } = await admin
              .from("playtime_snapshots")
              .update({
                total_minutes: nextMinutes,
                delta_minutes:
                  snapshot.delta_minutes + nextMinutes - previousMinutes,
              })
              .eq("id", snapshot.id)
              .eq("user_id", user.id);

            if (error) throw error;
          } else {
            const { error } = await admin
              .from("playtime_snapshots")
              .insert({
                user_id: user.id,
                user_game_id: userGameId,
                platform_id: platformId,
                snapshot_date: snapshotDate,
                total_minutes: nextMinutes,
                delta_minutes: nextMinutes - previousMinutes,
                source: "platform_sync",
              });

            if (error) throw error;
          }
        }
      } else {
        const { data: newUserGame, error } = await admin
          .from("user_games")
          .insert({
            user_id: user.id,
            game_id: gameId,
            platform_id: platformId,
            status:
              syncedGame.trophyProgressPercent === 100
                ? "completed"
                : syncedGame.playtimeMinutes > 0
                  ? "playing"
                  : "backlog",
            synced_playtime_minutes: syncedGame.playtimeMinutes,
            session_playtime_minutes: 0,
            manual_playtime_minutes: 0,
            imported_playtime_minutes: 0,
            primary_source: "platform_sync",
            last_played_at: syncedGame.lastPlayedAt,
            completed_at:
              syncedGame.trophyProgressPercent === 100 ? now : null,
            priority: 3,
            play_count: syncedGame.playCount,
            is_playtime_incomplete: syncedGame.playtimeMinutes === 0,
          })
          .select("id")
          .single();

        if (error || !newUserGame) {
          throw error ?? new Error(`Could not add ${syncedGame.name} to library.`);
        }

        userGameId = newUserGame.id;
        created += 1;
      }

      userGameIds.set(
        `${syncedGame.titleId}:${syncedGame.platformSlug}`,
        userGameId
      );
      processedCount += 1;
    }

    // Sync trophy definitions and the user's unlocked state.
    for (const trophy of payload.achievements) {
      const key = `${trophy.titleId}:${trophy.platformSlug}`;
      const gameId = gameIdsByTitle.get(key);
      const userGameId = userGameIds.get(key);

      if (!gameId || !userGameId || !trophy.trophyTier) continue;

      const externalId =
        `psn:${trophy.platformSlug}:${trophy.titleId}:${trophy.externalId}`;

      const { data: achievement, error: achievementError } = await admin
        .from("achievements")
        .upsert(
          {
            game_id: gameId,
            platform_slug: "psn",
            external_id: externalId,
            trophy_group_id: trophy.trophyGroupId,
            title: trophy.title,
            description: trophy.description,
            icon_url: trophy.iconUrl,
            trophy_tier: trophy.trophyTier,
            gamerscore: null,
            is_hidden: trophy.isHidden,
          },
          { onConflict: "game_id,platform_slug,external_id" }
        )
        .select("id")
        .single();

      if (achievementError || !achievement) {
        throw achievementError ?? new Error("Could not save trophy.");
      }

      const { error: userAchievementError } = await admin
        .from("user_achievements")
        .upsert(
          {
            user_id: user.id,
            achievement_id: achievement.id,
            user_game_id: userGameId,
            unlocked: trophy.unlocked,
            unlocked_at: trophy.unlockedAt,
            progress_percent: null,
            source: "platform_sync",
          },
          { onConflict: "user_id,achievement_id" }
        );

      if (userAchievementError) throw userAchievementError;
    }

    // Update connection metadata.
    const { error: connectionUpdateError } = await admin
      .from("connected_accounts")
      .update({
        last_synced_at: now,
        last_error: payload.warnings[0] ?? null,
        metadata: { trophyLevel: payload.trophyLevel },
      })
      .eq("user_id", user.id)
      .eq("platform_slug", "psn");

    if (connectionUpdateError) throw connectionUpdateError;

    const finalStatus = payload.warnings.length > 0 ? "partial" : "succeeded";

    const { data: completedJob, error: finishError } = await admin
      .from("sync_jobs")
      .update({
        status: finalStatus,
        items_processed: payload.games.length,
        items_created: created,
        items_updated: updated,
        finished_at: new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", user.id)
      .select("*")
      .single();

    if (finishError) throw finishError;

    const logRows = [
      {
        sync_job_id: jobId,
        user_id: user.id,
        level: "info",
        message: `PSN sync completed. Processed ${payload.games.length} games.`,
      },
      ...payload.warnings.map((warning) => ({
        sync_job_id: jobId!,
        user_id: user.id,
        level: "warn",
        message: warning,
      })),
    ];

    const { data: logs, error: logsError } = await admin
      .from("sync_logs")
      .insert(logRows)
      .select("*");

    if (logsError) throw logsError;

    return NextResponse.json({
      job: completedJob,
      logs: logs ?? [],
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "PSN sync failed.";

    console.error("PSN sync error:", error);

    if (jobId) {
      await admin
        .from("sync_jobs")
        .update({
          status: "failed",
          items_processed: processedCount,
          items_created: created,
          items_updated: updated,
          error_message: message,
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", user.id);

      await admin.from("sync_logs").insert({
        sync_job_id: jobId,
        user_id: user.id,
        level: "error",
        message,
      });
    }

    return NextResponse.json(
      { error: "PSN sync failed. Check the sync logs for details." },
      { status: 500 }
    );
  }
}
