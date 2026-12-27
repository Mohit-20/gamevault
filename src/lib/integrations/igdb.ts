import { IntervalRateLimiter, withRetry } from "@/lib/security/rate-limit";
import { slugify } from "@/lib/utils";
import type { Game, PlatformSlug } from "@/types/gamevault";

interface TwitchTokenCache {
  accessToken: string;
  expiresAt: number;
}

interface IgdbRawGame {
  id: number;
  name: string;
  slug?: string;
  summary?: string;
  first_release_date?: number;
  cover?: { image_id: string };
  artworks?: Array<{ image_id: string }>;
  genres?: Array<{ name: string }>;
  platforms?: Array<{ id: number; name: string }>;
  involved_companies?: Array<{
    developer?: boolean;
    publisher?: boolean;
    company?: { name: string };
  }>;
}

// Respect IGDB's 4 requests/sec limit (260ms minimum spacing)
const igdbLimiter = new IntervalRateLimiter(260);
let tokenCache: TwitchTokenCache | null = null;

export function isIgdbConfigured(): boolean {
  return Boolean(
    process.env.TWITCH_CLIENT_ID?.trim() &&
      process.env.TWITCH_CLIENT_SECRET?.trim()
  );
}

function mapIgdbPlatformId(id: number): PlatformSlug | null {
  switch (id) {
    case 167:
      return "ps5";
    case 48:
      return "ps4";
    case 169:
      return "xbox-series-x";
    case 49:
      return "xbox-one";
    case 130:
      return "switch";
    case 6:
      return "pc";
    default:
      return null;
  }
}

export function normalizeIgdbImageUrl(
  imageId: string | undefined,
  size: "cover_big" | "cover_big_2x" | "1080p" | "screenshot_med" = "cover_big_2x"
): string | null {
  if (!imageId) return null;
  return `https://images.igdb.com/igdb/image/upload/t_${size}/${imageId}.jpg`;
}

async function getTwitchAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 60_000) {
    return tokenCache.accessToken;
  }

  const clientId = process.env.TWITCH_CLIENT_ID?.trim();
  const clientSecret = process.env.TWITCH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error("IGDB credentials (TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET) are not configured.");
  }

  const url = new URL("https://id.twitch.tv/oauth2/token");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("client_secret", clientSecret);
  url.searchParams.set("grant_type", "client_credentials");

  const res = await fetch(url.toString(), {
    method: "POST",
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`Twitch OAuth token request failed with status ${res.status}.`);
  }

  const json = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache = {
    accessToken: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return tokenCache.accessToken;
}

function mapRawGameToDomain(raw: IgdbRawGame): Game {
  const developers =
    raw.involved_companies
      ?.filter((c) => c.developer && c.company?.name)
      .map((c) => c.company!.name) ?? [];
  const publishers =
    raw.involved_companies
      ?.filter((c) => c.publisher && c.company?.name)
      .map((c) => c.company!.name) ?? [];

  const platformSlugs = Array.from(
    new Set(
      (raw.platforms ?? [])
        .map((p) => mapIgdbPlatformId(p.id))
        .filter((p): p is PlatformSlug => p !== null)
    )
  );

  return {
    id: `igdb-${raw.id}`,
    igdbId: raw.id,
    slug: raw.slug ?? slugify(raw.name),
    title: raw.name,
    summary: raw.summary ?? null,
    coverUrl: normalizeIgdbImageUrl(raw.cover?.image_id, "cover_big_2x"),
    heroUrl: normalizeIgdbImageUrl(raw.artworks?.[0]?.image_id, "1080p"),
    genres: (raw.genres ?? []).map((g) => g.name).slice(0, 5),
    developer: developers[0] ?? null,
    publisher: publishers[0] ?? null,
    releaseDate: raw.first_release_date
      ? new Date(raw.first_release_date * 1000).toISOString().slice(0, 10)
      : null,
    estimatedHours: null,
    platformSlugs: platformSlugs.length > 0 ? platformSlugs : ["ps5", "xbox-series-x"],
    metadataSource: "igdb",
  };
}

export async function searchIgdbGames(
  query: string,
  limit = 12
): Promise<{ games: Game[]; source: "igdb_live" | "unconfigured" }> {
  if (!isIgdbConfigured()) {
    return { games: [], source: "unconfigured" };
  }

  const sanitized = query.replace(/["\\;]/g, "").trim();
  if (!sanitized) return { games: [], source: "igdb_live" };

  const clientId = process.env.TWITCH_CLIENT_ID!.trim();
  const body = `search "${sanitized}"; fields id,name,slug,summary,first_release_date,cover.image_id,artworks.image_id,genres.name,platforms.id,platforms.name,involved_companies.developer,involved_companies.publisher,involved_companies.company.name; where version_parent = null; limit ${Math.min(limit, 25)};`;

  const rawGames = await withRetry(async () =>
    igdbLimiter.schedule(async () => {
      const token = await getTwitchAccessToken();
      const res = await fetch("https://api.igdb.com/v4/games", {
        method: "POST",
        headers: {
          "Client-ID": clientId,
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          "Content-Type": "text/plain",
        },
        body,
        cache: "no-store",
      });

      if (res.status === 401) {
        tokenCache = null;
        throw new Error("IGDB token expired, retrying.");
      }
      if (!res.ok) {
        throw new Error(`IGDB API error (${res.status})`);
      }
      return (await res.json()) as IgdbRawGame[];
    })
  );

  // Deduplicate by lowercase normalized title
  const seen = new Set<string>();
  const mapped: Game[] = [];
  for (const raw of rawGames) {
    const key = raw.name.toLowerCase().trim();
    if (seen.has(key)) continue;
    seen.add(key);
    mapped.push(mapRawGameToDomain(raw));
  }

  return { games: mapped, source: "igdb_live" };
}

/** Curated offline fallback catalog so game search stays useful without Twitch keys. */
export const CURATED_CATALOG: Game[] = [
  {
    id: "cat-hollow-knight-silksong",
    slug: "hollow-knight-silksong",
    title: "Hollow Knight: Silksong",
    summary: "Play as Hornet, princess-protector of Hallownest, and adventure through a whole new kingdom haunted by silk and song.",
    coverUrl: "/covers/ember-citadel.svg",
    heroUrl: "/covers/ember-citadel.svg",
    genres: ["Metroidvania", "Action", "Indie"],
    developer: "Team Cherry",
    publisher: "Team Cherry",
    releaseDate: "2025-09-04",
    estimatedHours: 35,
    platformSlugs: ["ps5", "xbox-series-x", "pc", "switch"],
    metadataSource: "manual",
  },
  {
    id: "cat-ghost-of-yotei",
    slug: "ghost-of-yotei",
    title: "Ghost of Yōtei",
    summary: "A standalone samurai epic set in 1603 northern Japan around Mount Yōtei, blending sweeping landscapes and precise blade combat.",
    coverUrl: "/covers/crimson-ronin.svg",
    heroUrl: "/covers/crimson-ronin.svg",
    genres: ["Action", "Adventure"],
    developer: "Sucker Punch Productions",
    publisher: "Sony Interactive Entertainment",
    releaseDate: "2025-10-02",
    estimatedHours: 42,
    platformSlugs: ["ps5"],
    metadataSource: "manual",
  },
  {
    id: "cat-doom-dark-ages",
    slug: "doom-the-dark-ages",
    title: "DOOM: The Dark Ages",
    summary: "Step into the blood-stained boots of the DOOM Slayer in a dark medieval war against Hell with shield-saw combat.",
    coverUrl: "/covers/iron-bastion.svg",
    heroUrl: "/covers/iron-bastion.svg",
    genres: ["Shooter", "Action"],
    developer: "id Software",
    publisher: "Bethesda Softworks",
    releaseDate: "2025-05-15",
    estimatedHours: 18,
    platformSlugs: ["xbox-series-x", "ps5", "pc"],
    metadataSource: "manual",
  },
  {
    id: "cat-death-stranding-2",
    slug: "death-stranding-2-on-the-beach",
    title: "Death Stranding 2: On the Beach",
    summary: "Embark on an inspiring mission of human connection beyond the UCA across fractured coastal frontiers.",
    coverUrl: "/covers/tidal-horizon.svg",
    heroUrl: "/covers/tidal-horizon.svg",
    genres: ["Adventure", "Action"],
    developer: "Kojima Productions",
    publisher: "Sony Interactive Entertainment",
    releaseDate: "2025-06-26",
    estimatedHours: 48,
    platformSlugs: ["ps5"],
    metadataSource: "manual",
  },
  {
    id: "cat-fable",
    slug: "fable",
    title: "Fable",
    summary: "Return to the whimsical yet dangerous fairy-tale realm of Albion where every choice shapes your heroic legacy.",
    coverUrl: "/covers/verdant-crown.svg",
    heroUrl: "/covers/verdant-crown.svg",
    genres: ["RPG", "Adventure"],
    developer: "Playground Games",
    publisher: "Xbox Game Studios",
    releaseDate: "2026-04-21",
    estimatedHours: 45,
    platformSlugs: ["xbox-series-x", "pc"],
    metadataSource: "manual",
  },
];
