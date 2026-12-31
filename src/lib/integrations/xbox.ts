
import { withRetry } from "@/lib/security/rate-limit";
import type {
  ConnectorCapabilities,
  GameStatus,
  PlatformSlug,
} from "@/types/gamevault";

export const XBOX_CAPABILITIES: ConnectorCapabilities = {
  profile: true,
  trophyOrAchievementList: true,
  achievementUnlockDates: true,
  playedGamesList: true,
  playtime: "partial",
  historicalPlaytimeTimeline: false,
  notes:
    "Microsoft GDK/XSAPI is restricted to approved game studios — there is no public official Xbox consumer API. GameVault supports optional read-only sync via OpenXBL (unofficial, xbl.io, 150 req/hr free tier). Xbox playtime may be incomplete; use the GameVault session timer, manual entry, or CSV/JSON import for complete tracking.",
};

const OPENXBL_HEADERS = {
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
};

export function isOpenXblConfigured(): boolean {
  return Boolean(process.env.OPENXBL_API_KEY?.trim());
}

export interface XboxSyncProfile {
  xuid: string;
  gamertag: string;
  gamerscore: number;
  avatarUrl: string | null;
}

export interface XboxSyncedAchievement {
  titleId: string;
  externalId: string;
  title: string;
  description: string | null;
  iconUrl: string | null;
  gamerscore: number;
  unlocked: boolean;
  unlockedAt: string | null;
  isHidden: boolean;
}

export interface XboxSyncedGame {
  titleId: string;
  name: string;
  platformSlug: "xbox-series-x" | "xbox-one";
  gamerscoreEarned: number;
  gamerscoreTotal: number;
  lastPlayedAt: string | null;
  playtimeMinutes: number | null;
  isPlaytimeIncomplete: boolean;
  coverUrl: string | null;
}

interface OpenXblPlayer {
  xuid: string;
  gamertag: string;
  gamerScore?: string | number;
  displayPicRaw?: string;
}

interface OpenXblPlayerResponse {
  content?: {
    people?: OpenXblPlayer[];
  };
  people?: OpenXblPlayer[];
  code?: number;
}

interface OpenXblTitle {
  titleId: string;
  name: string;
  displayImage?: string;
  devices?: string[];
  titleHistory?: {
    lastTimePlayed?: string;
  };
  achievement?: {
    currentGamerscore?: number;
    totalGamerscore?: number;
  };
}

function getApiKey(override?: string): string {
  const key = override?.trim() || process.env.OPENXBL_API_KEY?.trim();

  if (!key) {
    throw new Error(
      "OpenXBL API key is not configured. Provide an OpenXBL key in Settings or set OPENXBL_API_KEY in .env.local."
    );
  }

  return key;
}

function checkOpenXblError(data: unknown): void {
  if (!data || typeof data !== "object") return;

  const response = data as {
    code?: number;
    content?: unknown;
  };

  if (
    typeof response.code === "number" &&
    response.code >= 400
  ) {
    throw new Error(
      `[OpenXBL] API error ${response.code}: ${JSON.stringify(response.content)}`
    );
  }
}

export async function verifyXboxGamertag(
  gamertag: string,
  apiKeyOverride?: string
): Promise<XboxSyncProfile> {
  const apiKey = getApiKey(apiKeyOverride);
  const encoded = encodeURIComponent(gamertag.trim());

  const data = await withRetry(async () => {
    const res = await fetch(
      `https://xbl.io/api/v2/search/${encoded}`,
      {
        headers: {
          ...OPENXBL_HEADERS,
          "X-Authorization": apiKey,
        },
        cache: "no-store",
      }
    );

    if (res.status === 401 || res.status === 403) {
      throw new Error("OpenXBL API key was rejected. Please verify your key.");
    }

    if (res.status === 429) {
      throw new Error(
        "OpenXBL rate limit reached (150 req/hr free tier). Try again shortly."
      );
    }

    if (!res.ok) {
      throw new Error(`OpenXBL lookup failed with status ${res.status}.`);
    }

    const json: unknown = await res.json();

    checkOpenXblError(json);

    console.log("[OpenXBL] Search response:", JSON.stringify(json).slice(0, 2000));

    return json as OpenXblPlayerResponse;
  });

  const person = data.content?.people?.[0] ?? data.people?.[0];

  if (!person) {
    throw new Error(
      `Xbox gamertag "${gamertag}" was not found via OpenXBL.`
    );
  }

  return {
    xuid: person.xuid,
    gamertag: person.gamertag,
    gamerscore: Number(person.gamerScore ?? 0),
    avatarUrl: person.displayPicRaw ?? null,
  };
}

export async function syncXboxTitlesViaOpenXbl(
  xuid: string,
  apiKeyOverride?: string
): Promise<{ games: XboxSyncedGame[]; achievements: XboxSyncedAchievement[]; warnings: string[] }> {
  const apiKey = getApiKey(apiKeyOverride);
  const warnings: string[] = [];

  // OpenXBL may return content as either an object or a JSON-encoded string.
  const unwrapContent = (value: unknown): unknown => {
    if (!value || typeof value !== "object") return value;
    const content = (value as Record<string, unknown>).content;
    if (typeof content === "string") {
      try { return JSON.parse(content) as unknown; } catch { return content; }
    }
    return content ?? value;
  };

  const requestJson = async (url: string): Promise<Record<string, unknown>> => {
    const safeUrl = assertOpenXblUrl(url);
    const response = await fetch(safeUrl, {
      headers: { ...OPENXBL_HEADERS, "X-Authorization": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("OpenXBL API key was rejected. Please verify your key.");
    }
    if (response.status === 429) {
      throw new Error("OpenXBL rate limit reached (150 req/hr free tier). Try syncing later.");
    }
    if (!response.ok) throw new Error(`OpenXBL request failed with status ${response.status}.`);
    const json = (await response.json()) as Record<string, unknown>;
    checkOpenXblError(json);
    return json;
  };

  const titlesJson = await withRetry(() =>
    requestJson(`https://xbl.io/api/v2/titles/${encodeURIComponent(xuid)}`)
  );
  const titlesContent = unwrapContent(titlesJson);
  const titles: OpenXblTitle[] = Array.isArray(titlesContent)
    ? titlesContent as OpenXblTitle[]
    : titlesContent && typeof titlesContent === "object" &&
        Array.isArray((titlesContent as Record<string, unknown>).titles)
      ? (titlesContent as { titles: OpenXblTitle[] }).titles
      : Array.isArray(titlesJson.titles)
        ? titlesJson.titles as OpenXblTitle[]
        : [];

  console.log("[OpenXBL] Titles returned:", titles.length);

  const games: XboxSyncedGame[] = titles
    .filter((title) => title && title.titleId != null && title.name)
    .map((title) => {
      const devices = (title.devices ?? []).map((device) => device.toLowerCase());
      const isSeries = devices.some((device) =>
        device.includes("scarlett") || device.includes("series")
      );
      return {
        titleId: String(title.titleId),
        name: title.name,
        platformSlug: isSeries ? "xbox-series-x" : "xbox-one",
        gamerscoreEarned: Number(title.achievement?.currentGamerscore ?? 0),
        gamerscoreTotal: Number(title.achievement?.totalGamerscore ?? 0),
        lastPlayedAt: title.titleHistory?.lastTimePlayed ?? null,
        playtimeMinutes: null,
        isPlaytimeIncomplete: true,
        coverUrl: title.displayImage ?? null,
      };
    });

  const achievements: XboxSyncedAchievement[] = [];
  let playtimeUnavailableCount = 0;

  const fetchAchievementPage = async (game: XboxSyncedGame): Promise<XboxSyncedAchievement[]> => {
    const json = await requestJson(
      `https://xbl.io/api/v2/achievements/player/${encodeURIComponent(xuid)}/${encodeURIComponent(game.titleId)}`
    );
    const content = unwrapContent(json);
    const contentObject = content && typeof content === "object"
      ? content as Record<string, unknown> : {};
    const rows = Array.isArray(contentObject.achievements)
      ? contentObject.achievements
      : Array.isArray(content) ? content : [];
    const result: XboxSyncedAchievement[] = [];

    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const id = String(item.id ?? item.achievementId ?? "");
      if (!id) continue;
      const state = String(item.progressState ?? item.progressionState ?? "").toLowerCase();
      const unlocked = state === "achieved" || state === "unlocked" || Boolean(item.isUnlocked);
      const rewards = Array.isArray(item.rewards)
        ? item.rewards as Array<Record<string, unknown>> : [];
      const scoreReward = rewards.find((reward) => String(reward.type).toLowerCase() === "gamerscore");
      const score = Number(item.gamerscore ?? item.value ?? scoreReward?.value ?? 0);
      const media = Array.isArray(item.mediaAssets)
        ? item.mediaAssets as Array<Record<string, unknown>> : [];
      const icon = media.find((asset) => String(asset.type).toLowerCase() === "icon")?.url;
      const progression = item.progression && typeof item.progression === "object"
        ? item.progression as Record<string, unknown> : {};

      result.push({
        titleId: game.titleId,
        externalId: id,
        title: String(item.name ?? item.title ?? `Achievement ${id}`),
        description: item.description ? String(item.description) : null,
        iconUrl: icon ? String(icon) : null,
        gamerscore: Number.isFinite(score) ? score : 0,
        unlocked,
        unlockedAt: progression.timeUnlocked ? String(progression.timeUnlocked)
          : item.timeUnlocked ? String(item.timeUnlocked) : null,
        isHidden: Boolean(item.isSecret ?? item.isHidden),
      });
    }
    return result;
  };

  const fetchMinutesPlayed = async (game: XboxSyncedGame): Promise<number | null> => {
    const json = await requestJson(
      `https://xbl.io/api/v2/achievements/stats/${encodeURIComponent(game.titleId)}`
    );
    const content = unwrapContent(json);
    if (!content || typeof content !== "object") return null;
    const collections = (content as Record<string, unknown>).statlistscollection;
    if (!Array.isArray(collections)) return null;

    for (const collection of collections) {
      if (!collection || typeof collection !== "object") continue;
      const stats = (collection as Record<string, unknown>).stats;
      if (!Array.isArray(stats)) continue;
      const stat = stats.find((entry) => entry && typeof entry === "object" &&
        String((entry as Record<string, unknown>).name ?? "").toLowerCase() === "minutesplayed"
      ) as Record<string, unknown> | undefined;
      if (!stat || stat.value == null) continue;
      const minutes = Number(stat.value);
      if (Number.isFinite(minutes) && minutes >= 0) return Math.round(minutes);
    }
    return null;
  };

  // Four titles at a time; each title requests achievements and playtime stats.
  for (let index = 0; index < games.length; index += 4) {
    const batch = games.slice(index, index + 4);
    await Promise.all(batch.map(async (game) => {
      const [achievementResult, playtimeResult] = await Promise.allSettled([
        fetchAchievementPage(game),
        fetchMinutesPlayed(game),
      ]);

      if (achievementResult.status === "fulfilled") {
        achievements.push(...achievementResult.value);
      } else {
        warnings.push(`Xbox achievements unavailable for ${game.name}: ${
          achievementResult.reason instanceof Error ? achievementResult.reason.message : "request failed"
        }`);
      }

      if (playtimeResult.status === "fulfilled" && playtimeResult.value !== null) {
        game.playtimeMinutes = playtimeResult.value;
        game.isPlaytimeIncomplete = false;
      } else {
        playtimeUnavailableCount += 1;
      }
    }));
  }

  if (playtimeUnavailableCount > 0) {
    warnings.push(`Xbox playtime was unavailable for ${playtimeUnavailableCount} of ${games.length} titles. Existing saved playtime was preserved for those games.`);
  }

  return { games, achievements, warnings };
}

function unwrapOpenXblContent(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const content = (value as Record<string, unknown>).content;
  if (typeof content === "string") {
    try {
      return JSON.parse(content) as unknown;
    } catch {
      return content;
    }
  }
  return content ?? value;
}

function assertOpenXblUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "https:" || parsed.hostname !== "xbl.io" || !parsed.pathname.startsWith("/api/v2/")) {
    throw new Error("Blocked unexpected OpenXBL endpoint URL.");
  }
  return parsed.toString();
}

async function openXblRequestJson(
  url: string,
  apiKey: string
): Promise<Record<string, unknown>> {
  const safeUrl = assertOpenXblUrl(url);
  const response = await fetch(safeUrl, {
    headers: { ...OPENXBL_HEADERS, "X-Authorization": apiKey },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 401 || response.status === 403) {
    throw new Error("OpenXBL API key was rejected. Please verify your key.");
  }
  if (response.status === 429) {
    throw new Error(
      "OpenXBL rate limit reached (150 req/hr free tier). Try syncing later."
    );
  }
  if (!response.ok) {
    throw new Error(`OpenXBL request failed with status ${response.status}.`);
  }
  const json = (await response.json()) as Record<string, unknown>;
  checkOpenXblError(json);
  return json;
}

/** Fast Phase 1 Xbox fetch: single API request for the player's title list only. */
export async function fetchXboxTitlesOnly(
  xuid: string,
  apiKeyOverride?: string
): Promise<{ games: XboxSyncedGame[]; warnings: string[] }> {
  const apiKey = getApiKey(apiKeyOverride);
  const titlesJson = await withRetry(() =>
    openXblRequestJson(
      `https://xbl.io/api/v2/titles/${encodeURIComponent(xuid)}`,
      apiKey
    )
  );
  const titlesContent = unwrapOpenXblContent(titlesJson);
  const titles: OpenXblTitle[] = Array.isArray(titlesContent)
    ? (titlesContent as OpenXblTitle[])
    : titlesContent &&
        typeof titlesContent === "object" &&
        Array.isArray((titlesContent as Record<string, unknown>).titles)
      ? (titlesContent as { titles: OpenXblTitle[] }).titles
      : Array.isArray(titlesJson.titles)
        ? (titlesJson.titles as OpenXblTitle[])
        : [];

  const seen = new Map<string, XboxSyncedGame>();
  for (const title of titles) {
    if (!title || title.titleId == null || !title.name) continue;
    const id = String(title.titleId);
    if (seen.has(id)) continue;
    const devices = (title.devices ?? []).map((device) => device.toLowerCase());
    const isSeries = devices.some(
      (device) => device.includes("scarlett") || device.includes("series")
    );
    seen.set(id, {
      titleId: id,
      name: title.name,
      platformSlug: isSeries ? "xbox-series-x" : "xbox-one",
      gamerscoreEarned: Number(title.achievement?.currentGamerscore ?? 0),
      gamerscoreTotal: Number(title.achievement?.totalGamerscore ?? 0),
      lastPlayedAt: title.titleHistory?.lastTimePlayed ?? null,
      playtimeMinutes: null,
      isPlaytimeIncomplete: true,
      coverUrl: title.displayImage ?? null,
    });
  }

  return { games: Array.from(seen.values()), warnings: [] };
}

/**
 * Phase 2 Xbox fetch: fetches achievements + playtime stats for a small batch
 * of titles concurrently. Never fails the batch on a single unavailable title.
 */
export async function fetchXboxDetailsBatch(
  xuid: string,
  titles: Array<{ titleId: string; name: string }>,
  apiKeyOverride?: string
): Promise<{
  achievements: XboxSyncedAchievement[];
  playtimeByTitleId: Record<string, { minutes: number | null; incomplete: boolean }>;
  warnings: string[];
  rateLimited: boolean;
}> {
  const apiKey = getApiKey(apiKeyOverride);
  const achievements: XboxSyncedAchievement[] = [];
  const playtimeByTitleId: Record<string, { minutes: number | null; incomplete: boolean }> = {};
  const warnings: string[] = [];
  let playtimeUnavailableCount = 0;
  let rateLimited = false;

  const fetchAchievementPage = async (
    titleId: string
  ): Promise<XboxSyncedAchievement[]> => {
    const json = await openXblRequestJson(
      `https://xbl.io/api/v2/achievements/player/${encodeURIComponent(xuid)}/${encodeURIComponent(titleId)}`,
      apiKey
    );
    const content = unwrapOpenXblContent(json);
    const contentObject =
      content && typeof content === "object"
        ? (content as Record<string, unknown>)
        : {};
    const rows = Array.isArray(contentObject.achievements)
      ? contentObject.achievements
      : Array.isArray(content)
        ? content
        : [];
    const result: XboxSyncedAchievement[] = [];

    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const id = String(item.id ?? item.achievementId ?? "");
      if (!id) continue;
      const state = String(item.progressState ?? item.progressionState ?? "").toLowerCase();
      const unlocked =
        state === "achieved" || state === "unlocked" || Boolean(item.isUnlocked);
      const rewards = Array.isArray(item.rewards)
        ? (item.rewards as Array<Record<string, unknown>>)
        : [];
      const scoreReward = rewards.find(
        (reward) => String(reward.type).toLowerCase() === "gamerscore"
      );
      const score = Number(item.gamerscore ?? item.value ?? scoreReward?.value ?? 0);
      const media = Array.isArray(item.mediaAssets)
        ? (item.mediaAssets as Array<Record<string, unknown>>)
        : [];
      const icon = media.find(
        (asset) => String(asset.type).toLowerCase() === "icon"
      )?.url;
      const progression =
        item.progression && typeof item.progression === "object"
          ? (item.progression as Record<string, unknown>)
          : {};

      result.push({
        titleId,
        externalId: id,
        title: String(item.name ?? item.title ?? `Achievement ${id}`),
        description: item.description ? String(item.description) : null,
        iconUrl: icon ? String(icon) : null,
        gamerscore: Number.isFinite(score) ? score : 0,
        unlocked,
        unlockedAt: progression.timeUnlocked
          ? String(progression.timeUnlocked)
          : item.timeUnlocked
            ? String(item.timeUnlocked)
            : null,
        isHidden: Boolean(item.isSecret ?? item.isHidden),
      });
    }
    return result;
  };

  const fetchMinutesPlayed = async (titleId: string): Promise<number | null> => {
    const json = await openXblRequestJson(
      `https://xbl.io/api/v2/achievements/stats/${encodeURIComponent(titleId)}`,
      apiKey
    );
    const content = unwrapOpenXblContent(json);
    if (!content || typeof content !== "object") return null;
    const collections = (content as Record<string, unknown>).statlistscollection;
    if (!Array.isArray(collections)) return null;

    for (const collection of collections) {
      if (!collection || typeof collection !== "object") continue;
      const stats = (collection as Record<string, unknown>).stats;
      if (!Array.isArray(stats)) continue;
      const stat = stats.find(
        (entry) =>
          entry &&
          typeof entry === "object" &&
          String((entry as Record<string, unknown>).name ?? "").toLowerCase() ===
            "minutesplayed"
      ) as Record<string, unknown> | undefined;
      if (!stat || stat.value == null) continue;
      const minutes = Number(stat.value);
      if (Number.isFinite(minutes) && minutes >= 0) return Math.round(minutes);
    }
    return null;
  };

  await Promise.all(
    titles.map(async (title) => {
      const [achievementResult, playtimeResult] = await Promise.allSettled([
        fetchAchievementPage(title.titleId),
        fetchMinutesPlayed(title.titleId),
      ]);

      if (achievementResult.status === "fulfilled") {
        achievements.push(...achievementResult.value);
      } else {
        const msg =
          achievementResult.reason instanceof Error
            ? achievementResult.reason.message
            : "request failed";
        if (msg.toLowerCase().includes("429") || msg.toLowerCase().includes("rate limit")) {
          rateLimited = true;
        }
        warnings.push(`Xbox achievements unavailable for ${title.name}: ${msg}`);
      }

      if (playtimeResult.status === "fulfilled" && playtimeResult.value !== null) {
        playtimeByTitleId[title.titleId] = {
          minutes: playtimeResult.value,
          incomplete: false,
        };
      } else {
        playtimeByTitleId[title.titleId] = { minutes: null, incomplete: true };
        playtimeUnavailableCount += 1;
        if (
          playtimeResult.status === "rejected" &&
          playtimeResult.reason instanceof Error &&
          playtimeResult.reason.message.toLowerCase().includes("rate limit")
        ) {
          rateLimited = true;
        }
      }
    })
  );

  if (playtimeUnavailableCount > 0) {
    warnings.push(
      `Xbox playtime unavailable for ${playtimeUnavailableCount} of ${titles.length} titles in this batch. Existing saved playtime was preserved.`
    );
  }

  return { achievements, playtimeByTitleId, warnings, rateLimited };
}

/**
 * Parses CSV playtime imports cleanly.
 * Expected columns: title,platform,playtime_minutes[,status,last_played_at]
 */
export function parsePlaytimeCsv(
  csvText: string
): Array<{
  title: string;
  platformSlug: PlatformSlug;
  playtimeMinutes: number;
  status?: GameStatus;
  lastPlayedAt?: string | null;
}> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const first = lines[0]!.toLowerCase();
  const hasHeader = first.includes("title") && first.includes("platform");
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const validPlatforms = new Set<PlatformSlug>([
    "ps5",
    "ps4",
    "xbox-series-x",
    "xbox-one",
    "pc",
    "switch",
  ]);

  const validStatuses = new Set<GameStatus>([
    "playing",
    "completed",
    "backlog",
    "wishlist",
    "paused",
    "dropped",
  ]);

  const rows: Array<{
    title: string;
    platformSlug: PlatformSlug;
    playtimeMinutes: number;
    status?: GameStatus;
    lastPlayedAt?: string | null;
  }> = [];

  for (const line of dataLines) {
    const cells = line
      .split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/)
      .map((c) => c.trim().replace(/^"|"$/g, ""));

    const title = cells[0];

    const rawPlatform = (cells[1] ?? "xbox-series-x")
      .toLowerCase()
      .replace(/\s+/g, "-");

    const rawMinutes = Number(cells[2] ?? 0);

    if (!title || Number.isNaN(rawMinutes) || rawMinutes < 0) {
      continue;
    }

    let platformSlug: PlatformSlug = "xbox-series-x";

    if (validPlatforms.has(rawPlatform as PlatformSlug)) {
      platformSlug = rawPlatform as PlatformSlug;
    } else if (
      rawPlatform.includes("ps5") ||
      rawPlatform.includes("playstation-5")
    ) {
      platformSlug = "ps5";
    } else if (rawPlatform.includes("ps4")) {
      platformSlug = "ps4";
    } else if (rawPlatform.includes("xbox")) {
      platformSlug = "xbox-series-x";
    } else if (rawPlatform.includes("switch")) {
      platformSlug = "switch";
    } else if (rawPlatform.includes("pc")) {
      platformSlug = "pc";
    }

    const rawStatus = cells[3]?.toLowerCase() as GameStatus | undefined;

    rows.push({
      title,
      platformSlug,
      playtimeMinutes: Math.round(rawMinutes),
      status:
        rawStatus && validStatuses.has(rawStatus)
          ? rawStatus
          : undefined,
      lastPlayedAt: cells[4] || null,
    });
  }

  return rows;
}
