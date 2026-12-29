import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { parsePlaytimeCsv } from "@/lib/integrations/xbox";
import { importPayloadSchema } from "@/lib/security/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { resolveRequestTimeZone } from "@/lib/sync/jobs";
import { localDateKey, slugify } from "@/lib/utils";
import type { Game, UserGame } from "@/types/gamevault";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  let rows: Array<{
    title: string;
    platformSlug: UserGame["platformSlug"];
    playtimeMinutes: number;
    status?: UserGame["status"];
    lastPlayedAt?: string | null;
  }> = [];

  if (typeof (body as { csv?: unknown }).csv === "string") {
    rows = parsePlaytimeCsv((body as { csv: string }).csv);
    if (rows.length === 0) {
      return NextResponse.json(
        { error: "No valid CSV rows found. Expected: title,platform,playtime_minutes[,status,last_played_at]" },
        { status: 400 }
      );
    }
  } else {
    const parsed = importPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed.", issues: parsed.error.issues },
        { status: 400 }
      );
    }
    rows = parsed.data.rows;
  }

  const now = new Date().toISOString();
  const timeZone = resolveRequestTimeZone(req);

  // --- Supabase mode ---
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();

    try {
      const uniqueSlugs = Array.from(new Set(rows.map((r) => r.platformSlug)));
      const { data: platformRows, error: platformError } = await admin
        .from("platforms")
        .select("id, slug")
        .in("slug", uniqueSlugs);

      if (platformError) throw platformError;

      const platformIdBySlug = new Map(
        (platformRows ?? []).map((p) => [p.slug, p.id])
      );

      let created = 0;
      let updated = 0;
      const skipped: string[] = [];

      for (const row of rows) {
        const platformId = platformIdBySlug.get(row.platformSlug);
        if (!platformId) {
          skipped.push(`${row.title}: unknown platform "${row.platformSlug}"`);
          continue;
        }

        // Find or create the master game record.
        const { data: existingGame, error: gameLookupError } = await admin
          .from("games")
          .select("id, platform_slugs")
          .ilike("title", row.title)
          .limit(1)
          .maybeSingle();

        if (gameLookupError) throw gameLookupError;

        let gameId: string;
        if (existingGame) {
          gameId = existingGame.id;
          const nextSlugs = Array.from(
            new Set([...(existingGame.platform_slugs ?? []), row.platformSlug])
          );
          if (nextSlugs.length !== (existingGame.platform_slugs ?? []).length) {
            await admin
              .from("games")
              .update({ platform_slugs: nextSlugs })
              .eq("id", gameId);
          }
        } else {
          const baseSlug = slugify(row.title) || `import-${Date.now()}`;
          const uniqueSlug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;
          const { data: newGame, error: insertGameError } = await admin
            .from("games")
            .insert({
              slug: uniqueSlug,
              title: row.title,
              summary: null,
              cover_url: "/covers/starfield-void.svg",
              hero_url: "/covers/starfield-void.svg",
              genres: ["Imported"],
              platform_slugs: [row.platformSlug],
              metadata_source: "manual",
            })
            .select("id")
            .single();

          if (insertGameError || !newGame) {
            throw insertGameError ?? new Error(`Could not create game: ${row.title}`);
          }
          gameId = newGame.id;
        }

        const { data: existingUserGame, error: ugLookupError } = await admin
          .from("user_games")
          .select("id, imported_playtime_minutes, status, last_played_at")
          .eq("user_id", user.id)
          .eq("game_id", gameId)
          .eq("platform_id", platformId)
          .maybeSingle();

        if (ugLookupError) throw ugLookupError;

        const safeLastPlayed =
          row.lastPlayedAt && !Number.isNaN(new Date(row.lastPlayedAt).getTime())
            ? new Date(row.lastPlayedAt).toISOString()
            : null;

        if (existingUserGame) {
          const previousImported = existingUserGame.imported_playtime_minutes ?? 0;
          const nextImported = row.playtimeMinutes;
          const updatePatch: Record<string, unknown> = {
            imported_playtime_minutes: nextImported,
            status: row.status ?? existingUserGame.status,
            last_played_at: safeLastPlayed ?? existingUserGame.last_played_at,
            updated_at: now,
          };
          if (row.status === "completed") {
            updatePatch.completed_at = now;
          }

          const { error: updateUgError } = await admin
            .from("user_games")
            .update(updatePatch)
            .eq("id", existingUserGame.id)
            .eq("user_id", user.id);

          if (updateUgError) throw updateUgError;
          updated += 1;

          // Only record a snapshot when an explicit last_played_at date is provided
          // and playtime increased, avoiding fabricated historical daily entries.
          if (safeLastPlayed && nextImported > previousImported) {
            const snapshotDate = localDateKey(safeLastPlayed, timeZone);
            const delta = nextImported - previousImported;
            const { data: snap } = await admin
              .from("playtime_snapshots")
              .select("id, delta_minutes")
              .eq("user_id", user.id)
              .eq("user_game_id", existingUserGame.id)
              .eq("snapshot_date", snapshotDate)
              .eq("source", "imported")
              .maybeSingle();

            if (snap) {
              await admin
                .from("playtime_snapshots")
                .update({
                  total_minutes: nextImported,
                  delta_minutes: snap.delta_minutes + delta,
                })
                .eq("id", snap.id)
                .eq("user_id", user.id);
            } else {
              await admin.from("playtime_snapshots").insert({
                user_id: user.id,
                user_game_id: existingUserGame.id,
                platform_id: platformId,
                snapshot_date: snapshotDate,
                total_minutes: nextImported,
                delta_minutes: delta,
                source: "imported",
              });
            }
          }
        } else {
          const { data: createdUg, error: insertUgError } = await admin
            .from("user_games")
            .insert({
              user_id: user.id,
              game_id: gameId,
              platform_id: platformId,
              status: row.status ?? (row.playtimeMinutes > 0 ? "playing" : "backlog"),
              synced_playtime_minutes: 0,
              session_playtime_minutes: 0,
              manual_playtime_minutes: 0,
              imported_playtime_minutes: row.playtimeMinutes,
              primary_source: "imported",
              last_played_at: safeLastPlayed ?? (row.playtimeMinutes > 0 ? now : null),
              completed_at: row.status === "completed" ? now : null,
              priority: 3,
              notes: "Imported via GameVault CSV/JSON importer.",
              play_count: null,
              is_playtime_incomplete: false,
            })
            .select("id")
            .single();

          if (insertUgError || !createdUg) {
            throw insertUgError ?? new Error(`Could not import library entry: ${row.title}`);
          }
          created += 1;

          // Record an imported snapshot only when the CSV supplied an explicit date.
          if (safeLastPlayed && row.playtimeMinutes > 0) {
            const snapshotDate = localDateKey(safeLastPlayed, timeZone);
            await admin.from("playtime_snapshots").upsert(
              {
                user_id: user.id,
                user_game_id: createdUg.id,
                platform_id: platformId,
                snapshot_date: snapshotDate,
                total_minutes: row.playtimeMinutes,
                delta_minutes: row.playtimeMinutes,
                source: "imported",
              },
              { onConflict: "user_game_id,snapshot_date,source" }
            );
          }
        }
      }

      return NextResponse.json({
        ok: true,
        source: "imported",
        processed: created + updated,
        created,
        updated,
        skipped,
      });
    } catch (error) {
      console.error("[Import] Supabase error:", error);
      return NextResponse.json(
        { error: "Could not import rows into Supabase." },
        { status: 500 }
      );
    }
  }

  // --- Local demo mode ---
  const stats = mutateDb((db) => {
    let created = 0;
    let updated = 0;

    for (const row of rows) {
      let game = db.games.find(
        (g) => g.title.toLowerCase().trim() === row.title.toLowerCase().trim()
      );
      if (!game) {
        const slug = slugify(row.title) || `import-${Date.now()}`;
        const newGame: Game = {
          id: `game-${slug}-${Math.random().toString(36).slice(2, 6)}`,
          slug,
          title: row.title,
          summary: null,
          coverUrl: "/covers/starfield-void.svg",
          heroUrl: "/covers/starfield-void.svg",
          genres: ["Imported"],
          developer: null,
          publisher: null,
          releaseDate: null,
          estimatedHours: null,
          platformSlugs: [row.platformSlug],
          metadataSource: "manual",
        };
        db.games.unshift(newGame);
        game = newGame;
      } else if (!game.platformSlugs.includes(row.platformSlug)) {
        game.platformSlugs.push(row.platformSlug);
      }

      const existing = db.userGames.find(
        (ug) => ug.gameId === game!.id && ug.platformSlug === row.platformSlug
      );
      if (existing) {
        existing.importedPlaytimeMinutes = row.playtimeMinutes;
        if (row.status) existing.status = row.status;
        if (row.lastPlayedAt) existing.lastPlayedAt = row.lastPlayedAt;
        existing.updatedAt = now;
        updated += 1;
      } else {
        db.userGames.unshift({
          id: `ug-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: db.profile.id,
          gameId: game.id,
          platformSlug: row.platformSlug,
          status: row.status ?? (row.playtimeMinutes > 0 ? "playing" : "backlog"),
          syncedPlaytimeMinutes: 0,
          sessionPlaytimeMinutes: 0,
          manualPlaytimeMinutes: 0,
          importedPlaytimeMinutes: row.playtimeMinutes,
          primarySource: "imported",
          lastPlayedAt: row.lastPlayedAt ?? (row.playtimeMinutes > 0 ? now : null),
          completedAt: row.status === "completed" ? now : null,
          personalRating: null,
          priority: 3,
          notes: "Imported via GameVault CSV/JSON importer.",
          playCount: null,
          isPlaytimeIncomplete: false,
          createdAt: now,
          updatedAt: now,
        });
        created += 1;
      }
    }

    return { processed: rows.length, created, updated };
  });

  return NextResponse.json({
    ok: true,
    source: "imported",
    ...stats,
  });
}
