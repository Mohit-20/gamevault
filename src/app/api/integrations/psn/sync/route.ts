import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  fetchPsnGamesAndSummary,
  fetchPsnTrophiesBatch,
  type PsnStoredCredentials,
} from "@/lib/integrations/psn";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import {
  chunkArray,
  classifySyncError,
  dedupeByKey,
  findActiveSyncJob,
  recoverStaleSyncJobs,
  resolveRequestTimeZone,
} from "@/lib/sync/jobs";
import { localDateKey, slugify } from "@/lib/utils";

export const maxDuration = 60;

interface PsnBatchTitle {
  gameId: string;
  userGameId: string;
  titleId: string;
  name: string;
  platformSlug: "ps5" | "ps4";
}

interface PsnSyncBody {
  phase?: "games" | "achievements";
  jobId?: string;
  batch?: PsnBatchTitle[];
  isFinal?: boolean;
  warningsCount?: number;
}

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

  let body: PsnSyncBody = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw) as PsnSyncBody;
  } catch {
    body = {};
  }

  const phase = body.phase === "achievements" ? "achievements" : "games";
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const timeZone = resolveRequestTimeZone(req);

  const loadPsnConnection = async () => {
    const { data: connection, error: connectionError } = await admin
      .from("connected_accounts")
      .select("id, encrypted_credentials, external_account_id, external_username, metadata")
      .eq("user_id", user.id)
      .eq("platform_slug", "psn")
      .eq("status", "connected")
      .maybeSingle();

    if (connectionError) throw connectionError;
    if (!connection?.encrypted_credentials) {
      return { error: "PlayStation Network is not connected. Connect it in Settings first." };
    }

    const credentials = JSON.parse(
      decryptSecret(connection.encrypted_credentials)
    ) as PsnStoredCredentials;

    if (!credentials.onlineId) {
      return {
        error: "PSN Online ID is missing. Disconnect and reconnect your PlayStation account.",
      };
    }

    return { connection, credentials };
  };

  // =========================================================================
  // Phase 2 — Batched trophy sync with bulk chunked Supabase upserts
  // =========================================================================
  if (phase === "achievements") {
    const jobId = body.jobId?.trim();
    const rawBatch = Array.isArray(body.batch) ? body.batch : [];
    const isFinal = Boolean(body.isFinal);

    if (!jobId) {
      return NextResponse.json({ error: "Missing sync jobId." }, { status: 400 });
    }

    const { data: job, error: jobLookupError } = await admin
      .from("sync_jobs")
      .select("id, status, items_processed, items_created, items_updated")
      .eq("id", jobId)
      .eq("user_id", user.id)
      .eq("platform_slug", "psn")
      .maybeSingle();

    if (jobLookupError || !job) {
      return NextResponse.json({ error: "Sync job not found." }, { status: 404 });
    }

    if (job.status !== "running") {
      return NextResponse.json({
        ok: true,
        job,
        batchWarnings: [],
        achievementsSynced: 0,
        stopped: true,
      });
    }

    try {
      const connRes = await loadPsnConnection();
      if ("error" in connRes) {
        await admin
          .from("sync_jobs")
          .update({
            status: "failed",
            error_message: connRes.error,
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId)
          .eq("user_id", user.id);

        return NextResponse.json(
          { error: connRes.error, errorType: "auth" },
          { status: 400 }
        );
      }

      const { credentials } = connRes;

      // Verify every userGameId belongs to this user before writing anything.
      const requestedUserGameIds = rawBatch.map((t) => t.userGameId).filter(Boolean);
      const { data: ownedRows } = requestedUserGameIds.length
        ? await admin
            .from("user_games")
            .select("id, game_id")
            .eq("user_id", user.id)
            .in("id", requestedUserGameIds)
        : { data: [] };

      const ownedMap = new Map(
        (ownedRows ?? []).map((row) => [row.id as string, row.game_id as string])
      );
      const validBatch = rawBatch.filter(
        (item) =>
          item.titleId &&
          ownedMap.has(item.userGameId) &&
          ownedMap.get(item.userGameId) === item.gameId
      );

      let achievementsSynced = 0;
      const batchWarnings: string[] = [];

      if (validBatch.length > 0) {
        const fetched = await fetchPsnTrophiesBatch(
          credentials,
          validBatch.map((t) => ({
            titleId: t.titleId,
            name: t.name,
            platformSlug: t.platformSlug,
          }))
        );
        batchWarnings.push(...fetched.warnings);

        // Persist refreshed token if issued.
        if (fetched.refreshedTokens?.refreshToken) {
          const encryptedCredentials = encryptSecret(
            JSON.stringify({
              npsso: credentials.npsso,
              refreshToken: fetched.refreshedTokens.refreshToken,
              onlineId: credentials.onlineId,
            })
          );
          await admin
            .from("connected_accounts")
            .update({ encrypted_credentials: encryptedCredentials })
            .eq("user_id", user.id)
            .eq("platform_slug", "psn");
        }

        const targetByTitleKey = new Map(
          validBatch.map((t) => [`${t.titleId}:${t.platformSlug}`, t])
        );

        const achRows = dedupeByKey(
          fetched.achievements.flatMap((trophy) => {
            const target = targetByTitleKey.get(`${trophy.titleId}:${trophy.platformSlug}`);
            if (!target || !trophy.trophyTier) return [];
            const externalId = `psn:${trophy.platformSlug}:${trophy.titleId}:${trophy.externalId}`;
            return [
              {
                game_id: target.gameId,
                platform_slug: "psn" as const,
                external_id: externalId,
                trophy_group_id: trophy.trophyGroupId,
                title: trophy.title,
                description: trophy.description,
                icon_url: trophy.iconUrl,
                trophy_tier: trophy.trophyTier,
                gamerscore: null,
                is_hidden: trophy.isHidden,
              },
            ];
          }),
          (row) => `${row.game_id}:${row.platform_slug}:${row.external_id}`
        );

        const savedAchIdByExt = new Map<string, string>();
        for (const chunk of chunkArray(achRows, 200)) {
          const { data: upserted, error: upsertErr } = await admin
            .from("achievements")
            .upsert(chunk, { onConflict: "game_id,platform_slug,external_id" })
            .select("id, game_id, external_id");
          if (upsertErr) throw upsertErr;
          for (const row of upserted ?? []) {
            savedAchIdByExt.set(`${row.game_id}:${row.external_id}`, row.id as string);
          }
        }

        const uaRows = dedupeByKey(
          fetched.achievements.flatMap((trophy) => {
            const target = targetByTitleKey.get(`${trophy.titleId}:${trophy.platformSlug}`);
            if (!target || !trophy.trophyTier) return [];
            const externalId = `psn:${trophy.platformSlug}:${trophy.titleId}:${trophy.externalId}`;
            const achId = savedAchIdByExt.get(`${target.gameId}:${externalId}`);
            if (!achId) return [];
            return [
              {
                user_id: user.id,
                achievement_id: achId,
                user_game_id: target.userGameId,
                unlocked: trophy.unlocked,
                unlocked_at: trophy.unlockedAt,
                progress_percent: null,
                source: "platform_sync" as const,
              },
            ];
          }),
          (row) => `${row.user_id}:${row.achievement_id}`
        );

        for (const chunk of chunkArray(uaRows, 200)) {
          const { error: uaErr } = await admin
            .from("user_achievements")
            .upsert(chunk, { onConflict: "user_id,achievement_id" });
          if (uaErr) throw uaErr;
        }
        achievementsSynced = uaRows.length;
      }

      if (batchWarnings.length > 0) {
        await admin.from("sync_logs").insert(
          batchWarnings.map((warning) => ({
            sync_job_id: jobId,
            user_id: user.id,
            level: "warn",
            message: warning,
          }))
        );
      }

      const totalWarnings = (body.warningsCount ?? 0) + batchWarnings.length;
      if (isFinal) {
        const finalStatus = totalWarnings > 0 ? "partial" : "succeeded";
        const { data: finishedJob } = await admin
          .from("sync_jobs")
          .update({
            status: finalStatus,
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId)
          .eq("user_id", user.id)
          .select("*")
          .single();

        await admin.from("sync_logs").insert({
          sync_job_id: jobId,
          user_id: user.id,
          level: "info",
          message: `PSN sync finished with status "${finalStatus}".`,
        });

        if (batchWarnings.length > 0) {
          await admin
            .from("connected_accounts")
            .update({ last_error: batchWarnings[0] ?? null })
            .eq("user_id", user.id)
            .eq("platform_slug", "psn");
        }

        return NextResponse.json({
          ok: true,
          job: finishedJob ?? job,
          achievementsSynced,
          batchWarnings,
        });
      }

      return NextResponse.json({
        ok: true,
        job,
        achievementsSynced,
        batchWarnings,
      });
    } catch (error) {
      const classified = classifySyncError(error);
      console.error("[PSN Sync Batch] Error:", classified.kind, classified.message);

      const status = classified.kind === "rate_limit" ? "partial" : "failed";
      const { data: updatedJob } = await admin
        .from("sync_jobs")
        .update({
          status,
          error_message: `[${classified.kind}] ${classified.message}`,
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", user.id)
        .select("*")
        .single();

      await admin.from("sync_logs").insert({
        sync_job_id: jobId,
        user_id: user.id,
        level: classified.kind === "rate_limit" ? "warn" : "error",
        message: `[${classified.kind}] ${classified.message}`,
      });

      return NextResponse.json(
        {
          error: classified.message,
          errorType: classified.kind,
          job: updatedJob ?? job,
        },
        { status: classified.kind === "rate_limit" ? 429 : 500 }
      );
    }
  }

  // =========================================================================
  // Phase 1 — Fast games, playtime & authoritative PSN trophy summary sync
  // =========================================================================
  let jobId: string | null = null;
  let processedCount = 0;
  let created = 0;
  let updated = 0;

  try {
    const connRes = await loadPsnConnection();
    if ("error" in connRes) {
      return NextResponse.json({ error: connRes.error }, { status: 400 });
    }
    const { connection, credentials } = connRes;

    // Recover abandoned running jobs before checking for active duplicates.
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

    const payload = await fetchPsnGamesAndSummary(credentials);

    if (payload.refreshedTokens?.refreshToken) {
      const encryptedCredentials = encryptSecret(
        JSON.stringify({
          npsso: credentials.npsso,
          refreshToken: payload.refreshedTokens.refreshToken,
          onlineId: credentials.onlineId,
        })
      );
      await admin
        .from("connected_accounts")
        .update({ encrypted_credentials: encryptedCredentials })
        .eq("user_id", user.id)
        .eq("platform_slug", "psn");
    }

    const { data: platforms, error: platformsError } = await admin
      .from("platforms")
      .select("id, slug")
      .in("slug", ["ps5", "ps4"]);

    if (platformsError) throw platformsError;
    const platformIds = new Map(
      (platforms ?? []).map((platform) => [platform.slug, platform.id])
    );

    const snapshotDate = localDateKey(new Date(), timeZone);
    const trophyTitlesQueue: PsnBatchTitle[] = [];

    for (const syncedGame of payload.games) {
      const platformId = platformIds.get(syncedGame.platformSlug);
      if (!platformId) continue;

      const slug = slugify(syncedGame.name);
      const { data: existingGame, error: gameLookupError } = await admin
        .from("games")
        .select("id, platform_slugs")
        .eq("slug", slug)
        .maybeSingle();

      if (gameLookupError) throw gameLookupError;

      let gameId: string;
      if (existingGame) {
        const platformSlugs = Array.from(
          new Set([...(existingGame.platform_slugs ?? []), syncedGame.platformSlug])
        );
        if (platformSlugs.length !== (existingGame.platform_slugs ?? []).length) {
          await admin
            .from("games")
            .update({ platform_slugs: platformSlugs })
            .eq("id", existingGame.id);
        }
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

      const { data: existingUserGame, error: userGameLookupError } = await admin
        .from("user_games")
        .select("id, synced_playtime_minutes, last_played_at")
        .eq("user_id", user.id)
        .eq("game_id", gameId)
        .eq("platform_id", platformId)
        .maybeSingle();

      if (userGameLookupError) throw userGameLookupError;

      const previousMinutes = existingUserGame?.synced_playtime_minutes ?? 0;
      const nextMinutes = Math.max(previousMinutes, syncedGame.playtimeMinutes);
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

        if (nextMinutes > previousMinutes) {
          const { data: snapshot } = await admin
            .from("playtime_snapshots")
            .select("id, total_minutes, delta_minutes")
            .eq("user_game_id", userGameId)
            .eq("snapshot_date", snapshotDate)
            .eq("source", "platform_sync")
            .maybeSingle();

          if (snapshot) {
            await admin
              .from("playtime_snapshots")
              .update({
                total_minutes: nextMinutes,
                delta_minutes:
                  snapshot.delta_minutes + nextMinutes - previousMinutes,
              })
              .eq("id", snapshot.id)
              .eq("user_id", user.id);
          } else {
            await admin.from("playtime_snapshots").insert({
              user_id: user.id,
              user_game_id: userGameId,
              platform_id: platformId,
              snapshot_date: snapshotDate,
              total_minutes: nextMinutes,
              delta_minutes: nextMinutes - previousMinutes,
              source: "platform_sync",
            });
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

      if (syncedGame.titleId && syncedGame.trophyProgressPercent !== null) {
        trophyTitlesQueue.push({
          gameId,
          userGameId,
          titleId: syncedGame.titleId,
          name: syncedGame.name,
          platformSlug: syncedGame.platformSlug,
        });
      }

      processedCount += 1;
    }

    // Preserve authoritative trophy summary in connected_accounts.metadata.
    const prevMetadata = (connection.metadata ?? {}) as Record<string, unknown>;
    await admin
      .from("connected_accounts")
      .update({
        last_synced_at: now,
        last_error: payload.warnings[0] ?? null,
        metadata: {
          ...prevMetadata,
          trophyLevel: payload.trophyLevel ?? prevMetadata.trophyLevel ?? null,
          earnedTrophies: payload.earnedTrophies ?? prevMetadata.earnedTrophies ?? null,
        },
      })
      .eq("user_id", user.id)
      .eq("platform_slug", "psn");

    const hasMore = trophyTitlesQueue.length > 0;
    const finalStatus = payload.warnings.length > 0 ? "partial" : "succeeded";

    const { data: savedJob } = await admin
      .from("sync_jobs")
      .update({
        status: hasMore ? "running" : finalStatus,
        items_processed: processedCount,
        items_created: created,
        items_updated: updated,
        finished_at: hasMore ? null : new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", user.id)
      .select("*")
      .single();

    await admin.from("sync_logs").insert([
      {
        sync_job_id: jobId,
        user_id: user.id,
        level: "info",
        message: `PSN games synced (${processedCount} games, ${created} added, ${updated} updated).${hasMore ? ` Fetching trophies for ${trophyTitlesQueue.length} titles...` : ""}`,
      },
      ...payload.warnings.map((warning) => ({
        sync_job_id: jobId!,
        user_id: user.id,
        level: "warn",
        message: warning,
      })),
    ]);

    return NextResponse.json({
      ok: true,
      job: savedJob,
      created,
      updated,
      warnings: payload.warnings,
      hasMore,
      titles: trophyTitlesQueue,
      batchSize: 4,
    });
  } catch (error) {
    const classified = classifySyncError(error);
    console.error("[PSN Sync] Error:", classified.kind, classified.message);

    if (jobId) {
      await admin
        .from("sync_jobs")
        .update({
          status: "failed",
          items_processed: processedCount,
          items_created: created,
          items_updated: updated,
          error_message: `[${classified.kind}] ${classified.message}`,
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("user_id", user.id);

      await admin.from("sync_logs").insert({
        sync_job_id: jobId,
        user_id: user.id,
        level: "error",
        message: `[${classified.kind}] ${classified.message}`,
      });
    }

    await admin
      .from("connected_accounts")
      .update({ last_error: classified.message })
      .eq("user_id", user.id)
      .eq("platform_slug", "psn");

    return NextResponse.json(
      {
        error:
          classified.kind === "auth"
            ? "PSN authentication failed or NPSSO token expired. Reconnect PlayStation in Settings."
            : classified.kind === "rate_limit"
              ? "PlayStation Network rate limit reached. Try syncing again shortly."
              : "PSN sync failed. Check sync logs for details.",
        errorType: classified.kind,
      },
      { status: classified.kind === "rate_limit" ? 429 : classified.kind === "auth" ? 401 : 500 }
    );
  }
}
