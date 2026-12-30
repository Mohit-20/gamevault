
import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { addGameSchema } from "@/lib/security/validation";
import { slugify } from "@/lib/utils";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Game, UserGame } from "@/types/gamevault";

export async function POST(req: NextRequest) {
  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const parsed = addGameSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const now = new Date().toISOString();
  const supabase = await createSupabaseServerClient();

  // Production: Save catalogue and user library records in Supabase.
  if (supabase) {
    const { data: authData, error: authError } =
      await supabase.auth.getUser();

    const user = authData.user;

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please sign in to save games." },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    if (profileError || !profile) {
      console.error("[GameVault] Profile lookup failed:", profileError);

      return NextResponse.json(
        {
          error:
            "Your GameVault profile is not ready. Sign out and sign in again.",
        },
        { status: 409 }
      );
    }

    const { data: platform, error: platformError } = await supabase
      .from("platforms")
      .select("id, slug")
      .eq("slug", input.platformSlug)
      .single();

    if (platformError || !platform) {
      console.error("[GameVault] Platform lookup failed:", platformError);

      return NextResponse.json(
        {
          error:
            "Platform catalogue is missing. Run the Supabase seed.sql file.",
        },
        { status: 500 }
      );
    }

    // Check whether the game already exists in the master catalogue.
    const { data: matchingGames, error: lookupError } = await supabase
      .from("games")
      .select(
        "id, slug, title, summary, cover_url, hero_url, genres, developer, publisher, release_date, estimated_hours, platform_slugs, metadata_source"
      )
      .ilike("title", input.title)
      .limit(1);

    if (lookupError) {
      console.error("[GameVault] Game catalogue lookup failed:", {
        message: lookupError.message,
        code: lookupError.code,
        details: lookupError.details,
        hint: lookupError.hint,
      });

      return NextResponse.json(
        { error: "Could not look up the game catalogue." },
        { status: 500 }
      );
    }

    let master = matchingGames?.[0] ?? null;

    // Insert the master game if it does not exist.
    if (!master) {
      const baseSlug = slugify(input.title) || "game";

      const { data: inserted, error: insertError } = await supabase
        .from("games")
        .insert({
          slug: `${baseSlug}-${Math.random()
            .toString(36)
            .slice(2, 7)}`,
          title: input.title,
          summary: input.summary ?? null,
          cover_url: input.coverUrl || "/covers/tidal-horizon.svg",
          hero_url:
            input.heroUrl ||
            input.coverUrl ||
            "/covers/tidal-horizon.svg",
          genres: input.genres.length > 0 ? input.genres : ["Action"],
          developer: input.developer ?? null,
          publisher: input.publisher ?? null,
          release_date: input.releaseDate || null,
          estimated_hours: input.estimatedHours ?? null,
          platform_slugs: [input.platformSlug],
          metadata_source: input.metadataSource,
        })
        .select(
          "id, slug, title, summary, cover_url, hero_url, genres, developer, publisher, release_date, estimated_hours, platform_slugs, metadata_source"
        )
        .single();

      if (insertError || !inserted) {
        console.error(
          "[GameVault] Game catalogue insert failed:",
          {
            message: insertError?.message,
            code: insertError?.code,
            details: insertError?.details,
            hint: insertError?.hint,
          }
        );

        return NextResponse.json(
          { error: "Could not save the game catalogue record." },
          { status: 500 }
        );
      }

      master = inserted;
    }

    // Preserve the exact IGDB identity so later metadata refreshes never rely on title matching.
    if (input.igdbId) {
      const admin = createSupabaseAdminClient();
      const { error: externalIdError } = await admin
        .from("game_external_ids")
        .upsert(
          { game_id: master.id, provider: "igdb", external_id: String(input.igdbId) },
          { onConflict: "provider,external_id", ignoreDuplicates: true }
        );
      if (externalIdError) {
        console.error("[GameVault] IGDB external ID mapping failed:", externalIdError.message);
      }
    }

    // Check whether the game is already in this user's library.
    const { data: existing, error: existingError } = await supabase
      .from("user_games")
      .select("id")
      .eq("user_id", user.id)
      .eq("game_id", master.id)
      .eq("platform_id", platform.id)
      .maybeSingle();

    if (existingError) {
      console.error("[GameVault] Existing library lookup failed:", existingError);

      return NextResponse.json(
        { error: "Could not check your library." },
        { status: 500 }
      );
    }

    if (existing) {
      return NextResponse.json(
        {
          error:
            "This game is already in your library for the selected platform.",
        },
        { status: 409 }
      );
    }

    // Insert the user's library record.
    const { data: savedRecord, error: saveError } = await supabase
      .from("user_games")
      .insert({
        user_id: user.id,
        game_id: master.id,
        platform_id: platform.id,
        status: input.status,
        manual_playtime_minutes: input.manualPlaytimeMinutes,
        primary_source: "manual",
        last_played_at:
          input.manualPlaytimeMinutes > 0 ? now : null,
        completed_at: input.status === "completed" ? now : null,
        priority: input.priority,
        notes: input.notes ?? null,
        play_count: input.manualPlaytimeMinutes > 0 ? 1 : 0,
      })
      .select(
        "id, user_id, game_id, platform_id, status, synced_playtime_minutes, session_playtime_minutes, manual_playtime_minutes, imported_playtime_minutes, primary_source, last_played_at, completed_at, personal_rating, priority, notes, play_count, is_playtime_incomplete, created_at, updated_at"
      )
      .single();

    if (saveError || !savedRecord) {
      console.error("[GameVault] User library insert failed:", {
        message: saveError?.message,
        code: saveError?.code,
        details: saveError?.details,
        hint: saveError?.hint,
      });

      return NextResponse.json(
        {
          error:
            "Game metadata was saved, but the library record could not be saved.",
        },
        { status: 500 }
      );
    }

    const game: Game = {
      id: master.id,
      slug: master.slug,
      title: master.title,
      summary: master.summary,
      coverUrl: master.cover_url,
      heroUrl: master.hero_url,
      genres: master.genres ?? [],
      developer: master.developer,
      publisher: master.publisher,
      releaseDate: master.release_date,
      estimatedHours: master.estimated_hours,
      platformSlugs: master.platform_slugs ?? [],
      metadataSource: master.metadata_source,
      igdbId: input.igdbId ?? null,
    };

    const userGame: UserGame = {
      id: savedRecord.id,
      userId: savedRecord.user_id,
      gameId: savedRecord.game_id,
      platformSlug: input.platformSlug,
      status: savedRecord.status,
      syncedPlaytimeMinutes: savedRecord.synced_playtime_minutes,
      sessionPlaytimeMinutes: savedRecord.session_playtime_minutes,
      manualPlaytimeMinutes: savedRecord.manual_playtime_minutes,
      importedPlaytimeMinutes: savedRecord.imported_playtime_minutes,
      primarySource: "manual",
      lastPlayedAt: savedRecord.last_played_at,
      completedAt: savedRecord.completed_at,
      personalRating: savedRecord.personal_rating,
      priority: savedRecord.priority,
      notes: savedRecord.notes,
      playCount: savedRecord.play_count,
      isPlaytimeIncomplete: savedRecord.is_playtime_incomplete,
      createdAt: savedRecord.created_at,
      updatedAt: savedRecord.updated_at,
    };

    return NextResponse.json(
      { duplicate: false, game, userGame },
      { status: 201 }
    );
  }

  // Local development mode remains file-backed.
  const result = mutateDb((db) => {
    let masterGame = db.games.find(
      (g) =>
        (input.igdbId && g.igdbId === input.igdbId) ||
        g.title.toLowerCase().trim() === input.title.toLowerCase().trim()
    );

    if (!masterGame) {
      const slugBase = slugify(input.title) || `game-${Date.now()}`;

      const newGame: Game = {
        id: `game-${slugBase}-${Math.random()
          .toString(36)
          .slice(2, 6)}`,
        slug: slugBase,
        title: input.title,
        summary: input.summary ?? null,
        coverUrl: input.coverUrl || "/covers/tidal-horizon.svg",
        heroUrl:
          input.heroUrl ||
          input.coverUrl ||
          "/covers/tidal-horizon.svg",
        genres: input.genres.length > 0 ? input.genres : ["Action"],
        developer: input.developer ?? null,
        publisher: input.publisher ?? null,
        releaseDate: input.releaseDate ?? null,
        estimatedHours: input.estimatedHours ?? null,
        platformSlugs: [input.platformSlug],
        metadataSource: input.metadataSource,
        igdbId: input.igdbId ?? null,
      };

      db.games.unshift(newGame);
      masterGame = newGame;
    } else if (!masterGame.platformSlugs.includes(input.platformSlug)) {
      masterGame.platformSlugs.push(input.platformSlug);
    }

    const existingRecord = db.userGames.find(
      (ug) =>
        ug.gameId === masterGame!.id &&
        ug.platformSlug === input.platformSlug
    );

    if (existingRecord) {
      return {
        duplicate: true,
        game: masterGame,
        userGame: existingRecord,
      };
    }

    const newRecord: UserGame = {
      id: `ug-${Date.now()}-${Math.random()
        .toString(36)
        .slice(2, 6)}`,
      userId: db.profile.id,
      gameId: masterGame.id,
      platformSlug: input.platformSlug,
      status: input.status,
      syncedPlaytimeMinutes: 0,
      sessionPlaytimeMinutes: 0,
      manualPlaytimeMinutes: input.manualPlaytimeMinutes,
      importedPlaytimeMinutes: 0,
      primarySource: "manual",
      lastPlayedAt:
        input.manualPlaytimeMinutes > 0 ? now : null,
      completedAt: input.status === "completed" ? now : null,
      personalRating: null,
      priority: input.priority,
      notes: input.notes ?? null,
      playCount: input.manualPlaytimeMinutes > 0 ? 1 : 0,
      isPlaytimeIncomplete: false,
      createdAt: now,
      updatedAt: now,
    };

    db.userGames.unshift(newRecord);

    return {
      duplicate: false,
      game: masterGame,
      userGame: newRecord,
    };
  });

  if (result.duplicate) {
    return NextResponse.json(
      {
        error:
          "This game is already in your library for the selected platform.",
        game: result.game,
        userGame: result.userGame,
      },
      { status: 409 }
    );
  }

  return NextResponse.json(result, { status: 201 });
}
