import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { addGameSchema } from "@/lib/security/validation";
import { slugify } from "@/lib/utils";
import type { Game, UserGame } from "@/types/gamevault";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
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

  const result = mutateDb((db) => {
    // Deduplicate master game by IGDB ID or normalized title
    let masterGame = db.games.find(
      (g) =>
        (input.igdbId && g.igdbId === input.igdbId) ||
        g.title.toLowerCase().trim() === input.title.toLowerCase().trim()
    );

    if (!masterGame) {
      const slugBase = slugify(input.title) || `game-${Date.now()}`;
      const newGame: Game = {
        id: `game-${slugBase}-${Math.random().toString(36).slice(2, 6)}`,
        slug: slugBase,
        title: input.title,
        summary: input.summary ?? null,
        coverUrl: input.coverUrl || "/covers/tidal-horizon.svg",
        heroUrl: input.heroUrl || input.coverUrl || "/covers/tidal-horizon.svg",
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
        ug.gameId === masterGame!.id && ug.platformSlug === input.platformSlug
    );
    if (existingRecord) {
      return { duplicate: true, game: masterGame, userGame: existingRecord };
    }

    const newRecord: UserGame = {
      id: `ug-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: db.profile.id,
      gameId: masterGame.id,
      platformSlug: input.platformSlug,
      status: input.status,
      syncedPlaytimeMinutes: 0,
      sessionPlaytimeMinutes: 0,
      manualPlaytimeMinutes: input.manualPlaytimeMinutes,
      importedPlaytimeMinutes: 0,
      primarySource: "manual",
      lastPlayedAt: input.manualPlaytimeMinutes > 0 ? now : null,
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
    return { duplicate: false, game: masterGame, userGame: newRecord };
  });

  if (result.duplicate) {
    return NextResponse.json(
      {
        error: "This game is already in your library for the selected platform.",
        game: result.game,
        userGame: result.userGame,
      },
      { status: 409 }
    );
  }

  return NextResponse.json(result, { status: 201 });
}
