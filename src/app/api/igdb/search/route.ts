import { NextRequest, NextResponse } from "next/server";
import {
  CURATED_CATALOG,
  isIgdbConfigured,
  searchIgdbGames,
} from "@/lib/integrations/igdb";
import { checkRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for") ?? "local";
  const limit = checkRateLimit(`igdb:${ip}`, 30, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please wait a moment." },
      { status: 429 }
    );
  }

  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const normQ = normalizeSearch(q);

  if (isIgdbConfigured() && q.length >= 2) {
    try {
      const result = await searchIgdbGames(q, 12);
      return NextResponse.json({
        games: result.games,
        source: "igdb_live",
        configured: true,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "IGDB search failed.";
      return NextResponse.json(
        {
          games: CURATED_CATALOG.filter((g) =>
            normalizeSearch(g.title).includes(normQ)
          ),
          source: "catalog_fallback",
          configured: true,
          warning: message,
        },
        { status: 200 }
      );
    }
  }

  const filtered = q
    ? CURATED_CATALOG.filter(
        (g) =>
          normalizeSearch(g.title).includes(normQ) ||
          g.genres.some((genre) => normalizeSearch(genre).includes(normQ))
      )
    : CURATED_CATALOG;

  return NextResponse.json({
    games: filtered,
    source: "catalog_fallback",
    configured: isIgdbConfigured(),
  });
}
