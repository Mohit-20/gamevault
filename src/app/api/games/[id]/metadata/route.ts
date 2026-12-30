import { NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { fetchIgdbGameMetadata, isIgdbConfigured, searchIgdbGames } from "@/lib/integrations/igdb";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  let igdbId: number | null = null;
  let gameTitle = "";

  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    }
    const { data: ownedRecord, error: ownedError } = await supabase
      .from("user_games")
      .select("game_id")
      .eq("game_id", id)
      .eq("user_id", authData.user.id)
      .limit(1)
      .maybeSingle();
    if (ownedError || !ownedRecord) {
      return NextResponse.json({ error: "Game not found in your library." }, { status: 404 });
    }
    const admin = createSupabaseAdminClient();
    const { data: gameRecord, error: gameError } = await admin
      .from("games")
      .select("title")
      .eq("id", id)
      .single();
    if (gameError || !gameRecord) {
      return NextResponse.json({ error: "Game catalogue record not found." }, { status: 404 });
    }
    gameTitle = gameRecord.title;
    const { data: externalId, error: externalError } = await admin
      .from("game_external_ids")
      .select("external_id")
      .eq("game_id", id)
      .eq("provider", "igdb")
      .maybeSingle();
    if (externalError) {
      return NextResponse.json({ error: "Could not look up IGDB mapping." }, { status: 500 });
    }
    igdbId = externalId ? Number(externalId.external_id) : null;
  } else {
    const game = mutateDb((db) => db.games.find((item) => item.id === id) ?? null);
    if (!game) return NextResponse.json({ error: "Game not found." }, { status: 404 });
    gameTitle = game.title;
    igdbId = game.igdbId ?? null;
  }

  if (!isIgdbConfigured()) {
    return NextResponse.json({ error: "IGDB credentials are not configured." }, { status: 503 });
  }
  try {
    // Existing PSN/Xbox imports may not have an IGDB mapping. Resolve only a unique
    // exact normalized title match; never silently attach a similarly named sequel.
    if (!igdbId) {
      const normalize = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const matches = await searchIgdbGames(gameTitle, 12);
      const exact = matches.games.filter((candidate) => normalize(candidate.title) === normalize(gameTitle) && candidate.igdbId);
      if (exact.length !== 1) {
        return NextResponse.json({ error: exact.length > 1 ? "Multiple exact IGDB matches found; metadata matching needs manual review." : "No exact IGDB match found for this title." }, { status: 409 });
      }
      igdbId = exact[0]?.igdbId ?? null;
      if (igdbId && supabase) {
        const admin = createSupabaseAdminClient();
        const { error } = await admin.from("game_external_ids").upsert(
          { game_id: id, provider: "igdb", external_id: String(igdbId) },
          { onConflict: "provider,external_id", ignoreDuplicates: true }
        );
        if (error) console.error("[GameVault] IGDB mapping persistence failed:", error.message);
      }
      if (igdbId && !supabase) {
        mutateDb((db) => {
          const game = db.games.find((item) => item.id === id);
          if (game) game.igdbId = igdbId;
        });
      }
    }
    if (!igdbId) return NextResponse.json({ error: "IGDB match unavailable." }, { status: 409 });
    const metadata = await fetchIgdbGameMetadata(igdbId);
    if (!metadata) return NextResponse.json({ error: "IGDB did not return this game." }, { status: 404 });

    // Read the current catalogue values so a sparse IGDB response cannot erase
    // metadata already stored by a previous enrichment or manual correction.
    let existingMetadata: {
      summary: string | null;
      developer: string | null;
      publisher: string | null;
      release_date: string | null;
      storyline: string | null;
      screenshots: string[];
      themes: string[];
      game_modes: string[];
      player_perspectives: string[];
      age_ratings: string[];
      franchise: string | null;
      collection: string | null;
      platform_names: string[];
      igdb_rating: number | null;
      igdb_rating_count: number | null;
      igdb_aggregated_rating: number | null;
      igdb_aggregated_rating_count: number | null;
    } = {
      summary: null, developer: null, publisher: null, release_date: null, storyline: null,
      screenshots: [], themes: [], game_modes: [], player_perspectives: [],
      age_ratings: [], franchise: null, collection: null, platform_names: [],
      igdb_rating: null, igdb_rating_count: null,
      igdb_aggregated_rating: null, igdb_aggregated_rating_count: null,
    };
    if (supabase) {
      const admin = createSupabaseAdminClient();
      const { data: current, error: currentError } = await admin
        .from("games")
        .select("summary,developer,publisher,release_date,storyline,screenshots,themes,game_modes,player_perspectives,age_ratings,franchise,collection,platform_names,igdb_rating,igdb_rating_count,igdb_aggregated_rating,igdb_aggregated_rating_count")
        .eq("id", id)
        .single();
      if (currentError || !current) {
        console.error("[GameVault] Existing metadata lookup failed:", currentError?.message);
        return NextResponse.json({ error: "Could not read existing game metadata." }, { status: 500 });
      }
      existingMetadata = current;
    } else {
      const current = mutateDb((db) => db.games.find((item) => item.id === id) ?? null);
      if (current) {
        existingMetadata = {
          summary: current.summary ?? null,
          developer: current.developer ?? null,
          publisher: current.publisher ?? null,
          release_date: current.releaseDate ?? null,
          storyline: current.storyline ?? null,
          screenshots: current.screenshots ?? [],
          themes: current.themes ?? [],
          game_modes: current.gameModes ?? [],
          player_perspectives: current.playerPerspectives ?? [],
          age_ratings: current.ageRatings ?? [],
          franchise: current.franchise ?? null,
          collection: current.collection ?? null,
          platform_names: current.platformNames ?? [],
          igdb_rating: current.igdbRating ?? null,
          igdb_rating_count: current.igdbRatingCount ?? null,
          igdb_aggregated_rating: current.igdbAggregatedRating ?? null,
          igdb_aggregated_rating_count: current.igdbAggregatedRatingCount ?? null,
        };
      }
    }

    const values = {
      summary: metadata.summary?.trim() || existingMetadata.summary,
      storyline: metadata.storyline?.trim() || existingMetadata.storyline,
      cover_url: metadata.coverUrl,
      hero_url: metadata.heroUrl,
      genres: metadata.genres,
      developer: metadata.developer?.trim() || existingMetadata.developer,
      publisher: metadata.publisher?.trim() || existingMetadata.publisher,
      release_date: metadata.releaseDate || existingMetadata.release_date,
      platform_slugs: metadata.platformSlugs,
      metadata_source: "igdb",
      screenshots: metadata.screenshots?.length ? metadata.screenshots : existingMetadata.screenshots,
      themes: metadata.themes?.length ? metadata.themes : existingMetadata.themes,
      game_modes: metadata.gameModes?.length ? metadata.gameModes : existingMetadata.game_modes,
      player_perspectives: metadata.playerPerspectives?.length ? metadata.playerPerspectives : existingMetadata.player_perspectives,
      age_ratings: metadata.ageRatings?.length ? metadata.ageRatings : existingMetadata.age_ratings,
      franchise: metadata.franchise?.trim() || existingMetadata.franchise,
      collection: metadata.collection?.trim() || existingMetadata.collection,
      platform_names: metadata.platformNames?.length ? metadata.platformNames : existingMetadata.platform_names,
      igdb_rating: metadata.igdbRating ?? existingMetadata.igdb_rating,
      igdb_rating_count: metadata.igdbRatingCount ?? existingMetadata.igdb_rating_count,
      igdb_aggregated_rating: metadata.igdbAggregatedRating ?? existingMetadata.igdb_aggregated_rating,
      igdb_aggregated_rating_count: metadata.igdbAggregatedRatingCount ?? existingMetadata.igdb_aggregated_rating_count,
      metadata_fetched_at: metadata.metadataFetchedAt,
    };

    if (supabase) {
      const admin = createSupabaseAdminClient();
      const { error } = await admin.from("games").update(values).eq("id", id);
      if (error) {
        console.error("[GameVault] IGDB metadata persistence failed:", error.message);
        return NextResponse.json({ error: "Metadata was fetched but could not be saved. Check that migrations 0004 and 0005 are applied." }, { status: 500 });
      }
    } else {
      mutateDb((db) => {
        const game = db.games.find((item) => item.id === id);
        if (!game) return;
        Object.assign(game, {
          summary: metadata.summary?.trim() || existingMetadata.summary,
          storyline: metadata.storyline?.trim() || existingMetadata.storyline,
          coverUrl: metadata.coverUrl,
          heroUrl: metadata.heroUrl,
          genres: metadata.genres,
          developer: metadata.developer?.trim() || existingMetadata.developer,
          publisher: metadata.publisher?.trim() || existingMetadata.publisher,
          releaseDate: metadata.releaseDate || existingMetadata.release_date,
          platformSlugs: metadata.platformSlugs,
          metadataSource: "igdb",
          screenshots: metadata.screenshots?.length ? metadata.screenshots : existingMetadata.screenshots,
          themes: metadata.themes?.length ? metadata.themes : existingMetadata.themes,
          gameModes: metadata.gameModes?.length ? metadata.gameModes : existingMetadata.game_modes,
          playerPerspectives: metadata.playerPerspectives?.length ? metadata.playerPerspectives : existingMetadata.player_perspectives,
          ageRatings: metadata.ageRatings?.length ? metadata.ageRatings : existingMetadata.age_ratings,
          franchise: metadata.franchise?.trim() || existingMetadata.franchise,
          collection: metadata.collection?.trim() || existingMetadata.collection,
          platformNames: metadata.platformNames?.length ? metadata.platformNames : existingMetadata.platform_names,
          igdbRating: metadata.igdbRating ?? existingMetadata.igdb_rating,
          igdbRatingCount: metadata.igdbRatingCount ?? existingMetadata.igdb_rating_count,
          igdbAggregatedRating: metadata.igdbAggregatedRating ?? existingMetadata.igdb_aggregated_rating,
          igdbAggregatedRatingCount: metadata.igdbAggregatedRatingCount ?? existingMetadata.igdb_aggregated_rating_count,
          metadataFetchedAt: metadata.metadataFetchedAt,
        });
      });
    }

    return NextResponse.json({ metadata });
  } catch (error) {
    console.error("[GameVault] IGDB metadata fetch failed:", error);
    return NextResponse.json({ error: "IGDB metadata request failed." }, { status: 502 });
  }
}
