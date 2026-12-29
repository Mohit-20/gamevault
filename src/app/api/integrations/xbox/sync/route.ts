import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  fetchXboxDetailsBatch,
  fetchXboxTitlesOnly,
} from "@/lib/integrations/xbox";
import { decryptSecret } from "@/lib/security/crypto";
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

interface XboxBatchTitle {
  gameId: string;
  userGameId: string;
  titleId: string;
  name: string;
  platformSlug: "xbox-series-x" | "xbox-one";
}

interface XboxSyncBody {
  phase?: "games" | "achievements";
  jobId?: string;
  batch?: XboxBatchTitle[];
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

  let body: XboxSyncBody = {};
  try {
    const raw = await req.text();
    if (raw.trim()) body = JSON.parse(raw) as XboxSyncBody;
  } catch {
    body = {};
  }

  const phase = body.phase === "achievements" ? "achievements" : "games";
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const timeZone = resolveRequestTimeZone(req);
  const snapshotDate = localDateKey(new Date(), timeZone);

  const loadXboxConnection = async () => {
    const { data: connection, error: connectionError } = await admin
      .from("connected_accounts")
      .select("id, encrypted_credentials, external_account_id, metadata")
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox")
      .eq("status", "connected")
      .maybeSingle();

    if (connectionError) throw connectionError;

    if (!connection?.encrypted_credentials) {
      return { error: "Xbox is not connected. Connect it in Settings first." };
    }

    const credentials = JSON.parse(
      decryptSecret(connection.encrypted_credentials)
    ) as { apiKey?: string; xuid?: string };

    const xuid = credentials.xuid || connection.external_account_id;

    if (!xuid || !credentials.apiKey) {
      return {
        error: "Xbox credentials are incomplete. Reconnect Xbox in Settings.",
      };
    }

    return { connection, xuid, apiKey: credentials.apiKey };
  };

  // =========================================================================
  // Phase 2 — Batched Xbox achievements + playtime stats with bulk upserts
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
      .eq("platform_slug", "xbox")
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
      const connRes = await loadXboxConnection();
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

      const { xuid, apiKey } = connRes;

      // Verify ownership of every userGameId before writing anything.
      const requestedIds = rawBatch.map((t) => t.userGameId).filter(Boolean);
      const { data: ownedRows } = requestedIds.length
        ? await admin
            .from("user_games")
            .select("id, game_id, platform_id, synced_playtime_minutes")
            .eq("user_id", user.id)
            .in("id", requestedIds)
        : { data: [] };

      const ownedMap = new Map(
        (ownedRows ?? []).map((row) => [row.id as string, row])
      );
      const validBatch = rawBatch.filter((item) => {
        const owned = ownedMap.get(item.userGameId);
        return item.titleId && owned && owned.game_id === item.gameId;
      });

      let achievementsSynced = 0;
      const batchWarnings: string[] = [];
      let rateLimited = false;

      if (validBatch.length > 0) {
        const fetched = await fetchXboxDetailsBatch(
          xuid,
          validBatch.map((t) => ({ titleId: t.titleId, name: t.name })),
          apiKey
        );
        batchWarnings.push(...fetched.warnings);
        rateLimited = fetched.rateLimited;

        // Update playtime honestly (never overwrite valid saved playtime with 0/null).
        for (const target of validBatch) {
          const playtimeInfo = fetched.playtimeByTitleId[target.titleId];
          const owned = ownedMap.get(target.userGameId);
          if (!playtimeInfo || !owned) continue;

          if (playtimeInfo.minutes !== null && !playtimeInfo.incomplete) {
            const previousMinutes = owned.synced_playtime_minutes ?? 0;
            const nextMinutes = Math.max(previousMinutes, playtimeInfo.minutes);

            await admin
              .from("user_games")
              .update({
                synced_playtime_minutes: nextMinutes,
                is_playtime_incomplete: false,
                updated_at: now,
              })
              .eq("id", target.userGameId)
              .eq("user_id", user.id);

            if (nextMinutes > previousMinutes) {
              const { data: snapshot } = await admin
                .from("playtime_snapshots")
                .select("id, total_minutes, delta_minutes")
                .eq("user_game_id", target.userGameId)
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
                  user_game_id: target.userGameId,
                  platform_id: owned.platform_id,
                  snapshot_date: snapshotDate,
                  total_minutes: nextMinutes,
                  delta_minutes: nextMinutes - previousMinutes,
                  source: "platform_sync",
                });
              }
            }
          }
        }

        const targetByTitleId = new Map(validBatch.map((t) => [t.titleId, t]));

        const achRows = dedupeByKey(
          fetched.achievements.flatMap((item) => {
            const target = targetByTitleId.get(item.titleId);
            if (!target) return [];
            const externalId = `xbox:${item.titleId}:${item.externalId}`;
            return [
              {
                game_id: target.gameId,
                platform_slug: "xbox" as const,
                external_id: externalId,
                trophy_group_id: "base",
                title: item.title,
                description: item.description,
                icon_url: item.iconUrl,
                trophy_tier: null,
                gamerscore: item.gamerscore,
                is_hidden: item.isHidden,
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
          fetched.achievements.flatMap((item) => {
            const target = targetByTitleId.get(item.titleId);
            if (!target) return [];
            const externalId = `xbox:${item.titleId}:${item.externalId}`;
            const achId = savedAchIdByExt.get(`${target.gameId}:${externalId}`);
            if (!achId) return [];
            return [
              {
                user_id: user.id,
                achievement_id: achId,
                user_game_id: target.userGameId,
                unlocked: item.unlocked,
                unlocked_at: item.unlockedAt,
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
      if (isFinal || rateLimited) {
        const finalStatus = totalWarnings > 0 || rateLimited ? "partial" : "succeeded";
        const { data: finishedJob } = await admin
          .from("sync_jobs")
          .update({
            status: finalStatus,
            error_message: rateLimited
              ? "OpenXBL rate limit reached mid-sync. Already-synced titles and achievements were preserved."
              : null,
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId)
          .eq("user_id", user.id)
          .select("*")
          .single();

        await admin.from("sync_logs").insert({
          sync_job_id: jobId,
          user_id: user.id,
          level: rateLimited ? "warn" : "info",
          message: rateLimited
            ? "Xbox sync paused early due to OpenXBL rate limit; saved data preserved."
            : `Xbox sync finished with status "${finalStatus}".`,
        });

        return NextResponse.json({
          ok: true,
          job: finishedJob ?? job,
          achievementsSynced,
          batchWarnings,
          rateLimited,
        });
      }

      return NextResponse.json({
        ok: true,
        job,
        achievementsSynced,
        batchWarnings,
        rateLimited: false,
      });
    } catch (error) {
      const classified = classifySyncError(error);
      console.error("[Xbox Sync Batch] Error:", classified.kind, classified.message);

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
  // Phase 1 — Fast single-request Xbox title list sync
  // =========================================================================
  let jobId: string | null = null;
  let processedCount = 0;
  let created = 0;
  let updated = 0;

  try {
    const connRes = await loadXboxConnection();
    if ("error" in connRes) {
      return NextResponse.json({ error: connRes.error }, { status: 400 });
    }
    const { connection, xuid, apiKey } = connRes;

    // Recover abandoned running jobs before checking for active duplicates.
    await recoverStaleSyncJobs(admin, user.id, "xbox");

    const activeJob = await findActiveSyncJob(admin, user.id, "xbox");
    if (activeJob) {
      return NextResponse.json(
        {
          error: "An Xbox sync is already running. Please wait for it to finish.",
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

    const payload = await fetchXboxTitlesOnly(xuid, apiKey);

    const { data: platforms, error: platformsError } = await admin
      .from("platforms")
      .select("id, slug")
      .in("slug", ["xbox-series-x", "xbox-one"]);

    if (platformsError) throw platformsError;

    const platformIds = new Map(
      (platforms ?? []).map((platform) => [platform.slug, platform.id])
    );

    for (const slug of ["xbox-series-x", "xbox-one"]) {
      if (!platformIds.has(slug)) {
        throw new Error(`Platform ${slug} is missing from the platforms table.`);
      }
    }

    const titlesQueue: XboxBatchTitle[] = [];

    for (const syncedGame of payload.games) {
      const platformId = platformIds.get(syncedGame.platformSlug);
      if (!platformId) continue;

      const externalId = syncedGame.titleId;

      const { data: externalRecord, error: externalError } = await admin
        .from("game_external_ids")
        .select("game_id")
        .eq("provider", "xbox")
        .eq("external_id", externalId)
        .maybeSingle();

      if (externalError) throw externalError;

      let gameId = externalRecord?.game_id as string | undefined;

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
            new Set([...(existingGame.platform_slugs ?? []), syncedGame.platformSlug])
          );
          if (platformSlugs.length !== (existingGame.platform_slugs ?? []).length) {
            await admin
              .from("games")
              .update({ platform_slugs: platformSlugs })
              .eq("id", gameId);
          }
        }
      }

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
          throw insertError ?? new Error(`Could not create game: ${syncedGame.name}`);
        }
        gameId = newGame.id;
      }

      if (!gameId) throw new Error(`Could not resolve game ID for ${syncedGame.name}.`);

      await admin.from("game_external_ids").upsert(
        {
          game_id: gameId,
          provider: "xbox",
          external_id: externalId,
          platform_slug: syncedGame.platformSlug,
        },
        { onConflict: "provider,external_id" }
      );

      const { data: existingUserGame, error: userGameLookupError } = await admin
        .from("user_games")
        .select("id, synced_playtime_minutes, last_played_at")
        .eq("user_id", user.id)
        .eq("game_id", gameId)
        .eq("platform_id", platformId)
        .maybeSingle();

      if (userGameLookupError) throw userGameLookupError;

      let userGameId: string;

      if (existingUserGame) {
        const { error } = await admin
          .from("user_games")
          .update({
            last_played_at:
              syncedGame.lastPlayedAt ?? existingUserGame.last_played_at ?? null,
            external_title_id: externalId,
            primary_source: "platform_sync",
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
            synced_playtime_minutes: 0,
            session_playtime_minutes: 0,
            manual_playtime_minutes: 0,
            imported_playtime_minutes: 0,
            primary_source: "platform_sync",
            last_played_at: syncedGame.lastPlayedAt,
            completed_at: null,
            priority: 3,
            play_count: null,
            is_playtime_incomplete: true,
          })
          .select("id")
          .single();

        if (error || !newUserGame) {
          throw error ?? new Error(`Could not add ${syncedGame.name} to library.`);
        }
        userGameId = newUserGame.id;
        created += 1;
      }

      titlesQueue.push({
        gameId,
        userGameId,
        titleId: externalId,
        name: syncedGame.name,
        platformSlug: syncedGame.platformSlug,
      });
      processedCount += 1;
    }

    const totalGamerscoreEarned = payload.games.reduce(
      (total, game) => total + game.gamerscoreEarned,
      0
    );
    const totalGamerscorePossible = payload.games.reduce(
      (total, game) => total + game.gamerscoreTotal,
      0
    );
    const prevMetadata = (connection.metadata ?? {}) as Record<string, unknown>;

    await admin
      .from("connected_accounts")
      .update({
        last_synced_at: now,
        last_error: null,
        metadata: {
          ...prevMetadata,
          gamerscore:
            totalGamerscoreEarned > 0
              ? totalGamerscoreEarned
              : (prevMetadata.gamerscore ?? 0),
          gamerscoreTotal:
            totalGamerscorePossible > 0
              ? totalGamerscorePossible
              : (prevMetadata.gamerscoreTotal ?? null),
        },
      })
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox");

    const hasMore = titlesQueue.length > 0;

    const { data: savedJob } = await admin
      .from("sync_jobs")
      .update({
        status: hasMore ? "running" : "succeeded",
        items_processed: processedCount,
        items_created: created,
        items_updated: updated,
        finished_at: hasMore ? null : new Date().toISOString(),
      })
      .eq("id", jobId)
      .eq("user_id", user.id)
      .select("*")
      .single();

    await admin.from("sync_logs").insert({
      sync_job_id: jobId,
      user_id: user.id,
      level: "info",
      message: `Xbox titles synced (${processedCount} games, ${created} added, ${updated} updated).${hasMore ? ` Fetching achievements & playtime in batches...` : ""}`,
    });

    return NextResponse.json({
      ok: true,
      job: savedJob,
      created,
      updated,
      warnings: payload.warnings,
      hasMore,
      titles: titlesQueue,
      batchSize: 5,
    });
  } catch (error) {
    const classified = classifySyncError(error);
    console.error("[Xbox Sync] Error:", classified.kind, classified.message);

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
      .eq("platform_slug", "xbox");

    return NextResponse.json(
      {
        error:
          classified.kind === "auth"
            ? "OpenXBL API key was rejected or expired. Reconnect Xbox in Settings."
            : classified.kind === "rate_limit"
              ? "OpenXBL rate limit reached (150 req/hr free tier). Try syncing again shortly."
              : classified.message,
        errorType: classified.kind,
      },
      { status: classified.kind === "rate_limit" ? 429 : classified.kind === "auth" ? 401 : 500 }
    );
  }
}
