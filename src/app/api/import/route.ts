import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { parsePlaytimeCsv } from "@/lib/integrations/xbox";
import { importPayloadSchema } from "@/lib/security/validation";
import { slugify } from "@/lib/utils";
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
