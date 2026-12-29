
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { syncXboxTitlesViaOpenXbl } from "@/lib/integrations/xbox";
import { decryptSecret } from "@/lib/security/crypto";
import { slugify } from "@/lib/utils";

export async function POST() {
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
  let jobId: string | null = null;

  try {
    // Load the user's Xbox connection and encrypted credentials.
    const { data: connection, error: connectionError } = await admin
      .from("connected_accounts")
      .select("id, encrypted_credentials, external_account_id")
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox")
      .eq("status", "connected")
      .maybeSingle();

    if (connectionError) throw connectionError;

    if (!connection?.encrypted_credentials) {
      return NextResponse.json(
        { error: "Xbox is not connected. Connect it in Settings first." },
        { status: 400 }
      );
    }

    const credentials = JSON.parse(
      decryptSecret(connection.encrypted_credentials)
    ) as { apiKey?: string; xuid?: string };

    const xuid = credentials.xuid || connection.external_account_id;

    if (!xuid || !credentials.apiKey) {
      return NextResponse.json(
        { error: "Xbox credentials are incomplete. Reconnect Xbox in Settings." },
        { status: 400 }
      );
    }

    // Create persistent sync job.
    const { data: job, error: jobError } = await admin
      .from("sync_jobs")
      .insert({
        user_id: user.id,
        connected_account_id: connection.id,
        platform_slug: "xbox",
        mode: "manual",
        status: "running",
        started_at: now,
      })
      .select("id")
      .single();

    if (jobError || !job) {
      throw jobError ?? new Error("Could not create Xbox sync job.");
    }

    jobId = job.id;

    // Fetch Xbox games and achievements from OpenXBL.
    const payload = await syncXboxTitlesViaOpenXbl(
      xuid,
      credentials.apiKey
    );

    // Resolve Xbox platform IDs.
    const { data: platforms, error: platformsError } = await admin
      .from("platforms")
      .select("id, slug")
      .in("slug", ["xbox-series-x", "xbox-one"]);

    if (platformsError) throw platformsError;

    const platformIds = new Map(
      (platforms ?? []).map((platform) => [
        platform.slug,
        platform.id,
      ])
    );

    for (const slug of ["xbox-series-x", "xbox-one"]) {
      if (!platformIds.has(slug)) {
        throw new Error(
          `Platform ${slug} is missing from the platforms table.`
        );
      }
    }

    let created = 0;
    let updated = 0;

    const gameIds = new Map<string, string>();
    const userGameIds = new Map<string, string>();

    // Save games and user library records.
    for (const syncedGame of payload.games) {
      const platformId = platformIds.get(syncedGame.platformSlug);

      if (!platformId) {
        throw new Error(
          `Missing platform ID for ${syncedGame.platformSlug}.`
        );
      }

      const externalId = syncedGame.titleId;

      // Find an existing game by its Xbox external ID first.
      const { data: externalRecord, error: externalError } = await admin
        .from("game_external_ids")
        .select("game_id")
        .eq("provider", "xbox")
        .eq("external_id", externalId)
        .maybeSingle();

      if (externalError) throw externalError;

      let gameId = externalRecord?.game_id as string | undefined;

      // Fall back to matching the game title.
      if (!gameId) {
        const { data: existingGame, error: lookupError } = await admin
          .from("games")
          .select("id, platform_slugs")
          .ilike("title", syncedGame.name)
          .limit(1)
          .maybeSingle();

        if (lookupError) throw lookupError;

        if (existingGame) {
          gameId = existingGame.id;

          const platformSlugs = Array.from(
            new Set([
              ...(existingGame.platform_slugs ?? []),
              syncedGame.platformSlug,
            ])
          );

          const { error } = await admin
            .from("games")
            .update({ platform_slugs: platformSlugs })
            .eq("id", gameId);

          if (error) throw error;
        }
      }

      // Create a new master game when no match exists.
      if (!gameId) {
        const baseSlug = slugify(syncedGame.name);
        const slug = `${baseSlug}-${externalId.toLowerCase()}`;

        const { data: newGame, error: insertError } = await admin
          .from("games")
          .insert({
            slug,
            title: syncedGame.name,
            summary: null,
            cover_url: syncedGame.coverUrl,
            hero_url: syncedGame.coverUrl,
            genres: ["Xbox"],
            platform_slugs: [syncedGame.platformSlug],
            metadata_source: "xbox",
          })
          .select("id")
          .single();

        if (insertError || !newGame) {
          throw insertError ?? new Error(
            `Could not create game: ${syncedGame.name}`
          );
        }

        gameId = newGame.id;
      }

      // Save the Xbox external title ID.
      const { error: externalSaveError } = await admin
        .from("game_external_ids")
        .upsert(
          {
            game_id: gameId,
            provider: "xbox",
            external_id: externalId,
            platform_slug: syncedGame.platformSlug,
          },
          { onConflict: "provider,external_id" }
        );

      if (externalSaveError) throw externalSaveError;

      if (!gameId) throw new Error(`Could not resolve game ID for ${syncedGame.name}.`);

      gameIds.set(externalId, gameId);

      // Find the user's platform-specific library record.
      const { data: existingUserGame, error: userGameLookupError } =
        await admin
          .from("user_games")
          .select("id, synced_playtime_minutes, status")
          .eq("user_id", user.id)
          .eq("game_id", gameId)
          .eq("platform_id", platformId)
          .maybeSingle();

      if (userGameLookupError) throw userGameLookupError;

      let userGameId: string;

      const playtime = Math.max(0, syncedGame.playtimeMinutes ?? 0);

      if (existingUserGame) {
        const { error } = await admin
          .from("user_games")
          .update({
            synced_playtime_minutes: Math.max(
              existingUserGame.synced_playtime_minutes ?? 0,
              playtime
            ),
            last_played_at: syncedGame.lastPlayedAt ?? null,
            external_title_id: externalId,
            primary_source: "platform_sync",
            is_playtime_incomplete: syncedGame.isPlaytimeIncomplete,
            updated_at: now,
          })
          .eq("id", existingUserGame.id)
          .eq("user_id", user.id);

        if (error) throw error;

        userGameId = existingUserGame.id;
        updated += 1;
      } else {
        const { data: newUserGame, error } = await admin
          .from("user_games")
          .insert({
            user_id: user.id,
            game_id: gameId,
            platform_id: platformId,
            external_title_id: externalId,
            status: syncedGame.lastPlayedAt ? "playing" : "backlog",
            synced_playtime_minutes: playtime,
            session_playtime_minutes: 0,
            manual_playtime_minutes: 0,
            imported_playtime_minutes: 0,
            primary_source: "platform_sync",
            last_played_at: syncedGame.lastPlayedAt,
            completed_at: null,
            priority: 3,
            play_count: null,
            is_playtime_incomplete: syncedGame.isPlaytimeIncomplete,
          })
          .select("id")
          .single();

        if (error || !newUserGame) {
          throw error ?? new Error(
            `Could not add ${syncedGame.name} to library.`
          );
        }

        userGameId = newUserGame.id;
        created += 1;
      }

      userGameIds.set(externalId, userGameId);
    }

    // Save Xbox achievement definitions and unlock states.
    for (const item of payload.achievements) {
      const gameId = gameIds.get(item.titleId);
      const userGameId = userGameIds.get(item.titleId);

      if (!gameId || !userGameId) continue;

      const externalId =
        `xbox:${item.titleId}:${item.externalId}`;

      const { data: achievement, error: achievementError } = await admin
        .from("achievements")
        .upsert(
          {
            game_id: gameId,
            platform_slug: "xbox",
            external_id: externalId,
            trophy_group_id: "base",
            title: item.title,
            description: item.description,
            icon_url: item.iconUrl,
            trophy_tier: null,
            gamerscore: item.gamerscore,
            is_hidden: item.isHidden,
          },
          { onConflict: "game_id,platform_slug,external_id" }
        )
        .select("id")
        .single();

      if (achievementError || !achievement) {
        throw achievementError ?? new Error(
          "Could not save Xbox achievement."
        );
      }

      const { error: userAchievementError } = await admin
        .from("user_achievements")
        .upsert(
          {
            user_id: user.id,
            achievement_id: achievement.id,
            user_game_id: userGameId,
            unlocked: item.unlocked,
            unlocked_at: item.unlockedAt,
            progress_percent: null,
            source: "platform_sync",
          },
          { onConflict: "user_id,achievement_id" }
        );

      if (userAchievementError) throw userAchievementError;
    }

    // Update the Xbox connection.
    const { error: connectionUpdateError } = await admin
      .from("connected_accounts")
      .update({
        last_synced_at: now,
        last_error: payload.warnings[0] ?? null,
        metadata: {
          gamerscore: payload.games.reduce(
            (total, game) => total + game.gamerscoreEarned,
            0
          ),
        },
      })
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox");

    if (connectionUpdateError) throw connectionUpdateError;

    // Complete the sync job.
    const finalStatus =
      payload.warnings.length > 0 ? "partial" : "succeeded";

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
        message: `Xbox sync completed. Processed ${payload.games.length} games.`,
      },
      ...payload.warnings.map((warning) => ({
        sync_job_id: jobId!,
        user_id: user.id,
        level: "warn",
        message: warning,
      })),
    ];

    const { error: logsError } = await admin
      .from("sync_logs")
      .insert(logRows);

    if (logsError) throw logsError;

    return NextResponse.json({
      ok: true,
      job: completedJob,
      created,
      updated,
      achievements: payload.achievements.length,
      warnings: payload.warnings,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Xbox sync failed.";

    console.error("[Xbox Sync] Error:", error);

    if (jobId) {
      await admin
        .from("sync_jobs")
        .update({
          status: "failed",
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

    await admin
      .from("connected_accounts")
      .update({ last_error: message })
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox");

    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
