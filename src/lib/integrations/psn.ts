import {
  exchangeAccessCodeForAuthTokens,
  exchangeNpssoForAccessCode,
  exchangeRefreshTokenForAuthTokens,
  getProfileFromUserName,
  getUserPlayedGames,
  getUserTitles,
  getTitleTrophies,
  getUserTrophiesEarnedForTitle,
  getUserTrophyProfileSummary,
} from "psn-api";

import { parseIsoDurationToMinutes } from "@/lib/utils";
import { withRetry } from "@/lib/security/rate-limit";
import type { ConnectorCapabilities } from "@/types/gamevault";

export const PSN_CAPABILITIES: ConnectorCapabilities = {
  profile: true,
  trophyOrAchievementList: true,
  achievementUnlockDates: true,
  playedGamesList: true,
  playtime: "supported",
  historicalPlaytimeTimeline: false,
  notes:
    "Uses the unofficial community psn-api wrapper. Sony offers no public consumer API. Requires your 64-character NPSSO cookie (never your PSN password), encrypted server-side with AES-256-GCM. Daily playtime history is captured forward-only via GameVault snapshots.",
};

export interface PsnSyncedGame {
  titleId: string;
  name: string;
  platformSlug: "ps5" | "ps4";
  playtimeMinutes: number;
  lastPlayedAt: string | null;
  playCount: number | null;
  coverUrl: string | null;
  trophyProgressPercent: number | null;
  earnedTrophies: {
    bronze: number;
    silver: number;
    gold: number;
    platinum: number;
  } | null;
}

export interface PsnSyncedAchievement {
  titleId: string;
  platformSlug: "ps5" | "ps4";
  externalId: string;
  trophyGroupId: string;
  title: string;
  description: string | null;
  iconUrl: string | null;
  trophyTier: "bronze" | "silver" | "gold" | "platinum" | null;
  isHidden: boolean;
  unlocked: boolean;
  unlockedAt: string | null;
}

export interface PsnEarnedTrophySummary {
  bronze: number;
  silver: number;
  gold: number;
  platinum: number;
}

export interface PsnSyncPayload {
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
  earnedTrophies: PsnEarnedTrophySummary | null;
  games: PsnSyncedGame[];
  achievements: PsnSyncedAchievement[];
  warnings: string[];
  refreshedTokens?: {
    accessToken: string;
    refreshToken?: string;
    expiresIn: number;
  };
}

export interface PsnStoredCredentials {
  npsso: string;
  refreshToken?: string;
  onlineId: string;
}

/** Exchange NPSSO for tokens and verify the PSN profile. */
export async function verifyAndAuthenticatePsn(
  npsso: string
): Promise<{
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
  earnedTrophies?: PsnEarnedTrophySummary | null;
  refreshToken?: string;
}> {
  const accessCode = await withRetry(
    () => exchangeNpssoForAccessCode(npsso),
    {
      retries: 2,
      baseDelayMs: 500,
    }
  );

  const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
  const auth = { accessToken: tokens.accessToken };

  // Use "me" to resolve the authenticated user's own profile (not a hardcoded gamertag).
  const { profile } = await getProfileFromUserName(auth, "me");

  const avatarUrl =
    profile.avatarUrls?.find((a) => a.size === "l")?.avatarUrl ??
    profile.avatarUrls?.[0]?.avatarUrl ??
    null;

  let trophyLevel: number | null = null;
  let earnedTrophies: PsnEarnedTrophySummary | null = null;

  try {
    const summary = await getUserTrophyProfileSummary(auth, "me");
    const lvl = Number(summary.trophyLevel);
    trophyLevel = Number.isFinite(lvl) ? lvl : null;
    if (summary.earnedTrophies) {
      earnedTrophies = {
        bronze: Number(summary.earnedTrophies.bronze ?? 0),
        silver: Number(summary.earnedTrophies.silver ?? 0),
        gold: Number(summary.earnedTrophies.gold ?? 0),
        platinum: Number(summary.earnedTrophies.platinum ?? 0),
      };
    }
  } catch {
    // Trophy summary may be hidden by PSN privacy settings.
  }

  return {
    onlineId: profile.onlineId,
    accountId: profile.accountId,
    avatarUrl,
    trophyLevel,
    earnedTrophies,
    refreshToken: tokens.refreshToken,
  };
}

/** Authenticates using refresh token (with NPSSO fallback). */
export async function authenticatePsn(creds: PsnStoredCredentials): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}> {
  if (creds.refreshToken) {
    try {
      const refreshed = await exchangeRefreshTokenForAuthTokens(creds.refreshToken);
      return {
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken ?? creds.refreshToken,
        expiresIn: refreshed.expiresIn,
      };
    } catch {
      // Fall through to NPSSO exchange.
    }
  }
  const accessCode = await withRetry(
    () => exchangeNpssoForAccessCode(creds.npsso),
    { retries: 1, baseDelayMs: 400 }
  );
  const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
  };
}

/** Fast Phase 1 PSN fetch: profile, authoritative trophy summary, and games list only. */
export async function fetchPsnGamesAndSummary(
  creds: PsnStoredCredentials
): Promise<Omit<PsnSyncPayload, "achievements">> {
  if (!creds.onlineId) {
    throw new Error(
      "PSN Online ID is missing from stored credentials. Please reconnect your PlayStation account."
    );
  }

  const warnings: string[] = [];
  const tokens = await authenticatePsn(creds);
  const auth = { accessToken: tokens.accessToken };

  const { profile } = await getProfileFromUserName(auth, creds.onlineId);
  const onlineId = profile.onlineId;
  const accountId = profile.accountId;
  const avatarUrl =
    profile.avatarUrls?.find((a) => a.size === "l")?.avatarUrl ??
    profile.avatarUrls?.[0]?.avatarUrl ??
    null;

  let trophyLevel: number | null = null;
  let earnedTrophies: PsnEarnedTrophySummary | null = null;

  try {
    const summary = await getUserTrophyProfileSummary(auth, "me");
    const lvl = Number(summary.trophyLevel);
    trophyLevel = Number.isFinite(lvl) ? lvl : null;
    if (summary.earnedTrophies) {
      earnedTrophies = {
        bronze: Number(summary.earnedTrophies.bronze ?? 0),
        silver: Number(summary.earnedTrophies.silver ?? 0),
        gold: Number(summary.earnedTrophies.gold ?? 0),
        platinum: Number(summary.earnedTrophies.platinum ?? 0),
      };
    }
  } catch {
    warnings.push(
      "Trophy summary could not be retrieved (check PSN privacy settings)."
    );
  }

  const gameMap = new Map<string, PsnSyncedGame>();

  const [playedRes, titlesRes] = await Promise.allSettled([
    withRetry(
      () => getUserPlayedGames(auth, "me", { limit: 100, offset: 0 }),
      { retries: 1, baseDelayMs: 500 }
    ),
    withRetry(
      () => getUserTitles(auth, "me", { limit: 200 }),
      { retries: 1, baseDelayMs: 500 }
    ),
  ]);

  if (playedRes.status === "fulfilled") {
    for (const item of playedRes.value.titles ?? []) {
      const platformSlug: "ps5" | "ps4" =
        String(item.category).toLowerCase().includes("ps5") ? "ps5" : "ps4";
      const key = `${platformSlug}:${item.name.toLowerCase().trim()}`;
      gameMap.set(key, {
        titleId: String(item.titleId ?? key),
        name: item.name,
        platformSlug,
        playtimeMinutes: parseIsoDurationToMinutes(item.playDuration),
        lastPlayedAt: item.lastPlayedDateTime ?? null,
        playCount: item.playCount ?? null,
        coverUrl: item.imageUrl ?? null,
        trophyProgressPercent: null,
        earnedTrophies: null,
      });
    }
  } else {
    warnings.push(
      "Played games & playtime endpoint failed or is restricted by privacy settings."
    );
  }

  if (titlesRes.status === "fulfilled") {
    for (const t of titlesRes.value.trophyTitles ?? []) {
      const platformSlug: "ps5" | "ps4" = String(t.trophyTitlePlatform)
        .toUpperCase()
        .includes("PS5")
        ? "ps5"
        : "ps4";
      const key = `${platformSlug}:${t.trophyTitleName.toLowerCase().trim()}`;
      const existing = gameMap.get(key);
      if (existing) {
        existing.titleId = t.npCommunicationId;
        existing.trophyProgressPercent = t.progress;
        existing.earnedTrophies = t.earnedTrophies;
        if (!existing.coverUrl && t.trophyTitleIconUrl) {
          existing.coverUrl = t.trophyTitleIconUrl;
        }
      } else {
        gameMap.set(key, {
          titleId: t.npCommunicationId,
          name: t.trophyTitleName,
          platformSlug,
          playtimeMinutes: 0,
          lastPlayedAt: t.lastUpdatedDateTime ?? null,
          playCount: null,
          coverUrl: t.trophyTitleIconUrl ?? null,
          trophyProgressPercent: t.progress,
          earnedTrophies: t.earnedTrophies,
        });
      }
    }
  } else {
    warnings.push("Trophy titles could not be synced from PlayStation Network.");
  }

  return {
    onlineId,
    accountId,
    avatarUrl,
    trophyLevel,
    earnedTrophies,
    games: Array.from(gameMap.values()),
    warnings,
    refreshedTokens: tokens,
  };
}

/** Phase 2 PSN fetch: trophy details for a small batch of games concurrently. */
export async function fetchPsnTrophiesBatch(
  creds: PsnStoredCredentials,
  titles: Array<{ titleId: string; name: string; platformSlug: "ps5" | "ps4" }>
): Promise<{
  achievements: PsnSyncedAchievement[];
  warnings: string[];
  refreshedTokens: { accessToken: string; refreshToken?: string; expiresIn: number };
}> {
  const tokens = await authenticatePsn(creds);
  const auth = { accessToken: tokens.accessToken };
  const achievements: PsnSyncedAchievement[] = [];
  const warnings: string[] = [];

  await Promise.all(
    titles.map(async (game) => {
      const npServiceName = game.platformSlug === "ps4" ? "trophy" : "trophy2";
      try {
        const [definitions, earned] = await Promise.all([
          getTitleTrophies(auth, game.titleId, "all", {
            npServiceName,
            limit: 1000,
          }),
          getUserTrophiesEarnedForTitle(auth, "me", game.titleId, "all", {
            npServiceName,
            limit: 1000,
          }),
        ]);

        const earnedById = new Map(
          (earned.trophies ?? []).map((item) => [String(item.trophyId), item])
        );

        for (const trophy of definitions.trophies ?? []) {
          const externalId = String(trophy.trophyId);
          const userTrophy = earnedById.get(externalId);
          const rawTier = String(trophy.trophyType ?? "").toLowerCase();
          const tier = ["bronze", "silver", "gold", "platinum"].includes(rawTier)
            ? (rawTier as PsnSyncedAchievement["trophyTier"])
            : null;
          if (!tier) continue;

          achievements.push({
            titleId: game.titleId,
            platformSlug: game.platformSlug,
            externalId,
            trophyGroupId: "all",
            title: String(trophy.trophyName ?? `Trophy ${externalId}`),
            description: trophy.trophyDetail ? String(trophy.trophyDetail) : null,
            iconUrl: trophy.trophyIconUrl ? String(trophy.trophyIconUrl) : null,
            trophyTier: tier,
            isHidden: Boolean(trophy.trophyHidden),
            unlocked: Boolean(userTrophy?.earned),
            unlockedAt: userTrophy?.earnedDateTime
              ? String(userTrophy.earnedDateTime)
              : null,
          });
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "PSN request failed";
        warnings.push(`Trophy details unavailable for ${game.name}: ${message}`);
      }
    })
  );

  return { achievements, warnings, refreshedTokens: tokens };
}

/** Sync played games, playtime, and trophy summaries from PSN. */
export async function syncPsnAccountData(
  creds: PsnStoredCredentials
): Promise<PsnSyncPayload> {
  const syncStartedAt = Date.now();

  const log = (message: string) => {
    const elapsed = ((Date.now() - syncStartedAt) / 1000).toFixed(1);
    console.log(`[PSN SYNC +${elapsed}s] ${message}`);
  };

  const warnings: string[] = [];

  let accessToken: string;
  let newRefreshToken: string | undefined = creds.refreshToken;
  let expiresIn = 3600;

  log("Starting PSN authentication");

  if (creds.refreshToken) {
    try {
      log("Refreshing PSN access token");

      const refreshed = await exchangeRefreshTokenForAuthTokens(
        creds.refreshToken
      );

      accessToken = refreshed.accessToken;
      newRefreshToken = refreshed.refreshToken ?? creds.refreshToken;
      expiresIn = refreshed.expiresIn;

      log("Access token refreshed successfully");
    } catch (error) {
      log(
        `Refresh failed; falling back to NPSSO: ${
          error instanceof Error ? error.message : "Unknown error"
        }`
      );

      const accessCode = await exchangeNpssoForAccessCode(creds.npsso);
      const tokens = await exchangeAccessCodeForAuthTokens(accessCode);

      accessToken = tokens.accessToken;
      newRefreshToken = tokens.refreshToken;
      expiresIn = tokens.expiresIn;

      log("NPSSO authentication successful");
    }
  } else {
    log("No refresh token; authenticating through NPSSO");

    const accessCode = await exchangeNpssoForAccessCode(creds.npsso);
    const tokens = await exchangeAccessCodeForAuthTokens(accessCode);

    accessToken = tokens.accessToken;
    newRefreshToken = tokens.refreshToken;
    expiresIn = tokens.expiresIn;

    log("NPSSO authentication successful");
  }

  const auth = { accessToken };

  if (!creds.onlineId) {
    throw new Error(
      "PSN Online ID is missing from stored credentials. Please reconnect your PlayStation account."
    );
  }

  log(`Resolving PSN profile for ${creds.onlineId}`);

  const { profile } = await getProfileFromUserName(auth, creds.onlineId);

  const onlineId = profile.onlineId;
  const accountId = profile.accountId;

  const avatarUrl =
    profile.avatarUrls?.find((a) => a.size === "l")?.avatarUrl ??
    profile.avatarUrls?.[0]?.avatarUrl ??
    null;

  log("PSN profile retrieved");

  let trophyLevel: number | null = null;

  try {
    log("Fetching trophy profile summary");

    const summary = await getUserTrophyProfileSummary(auth, "me");
    const lvl = Number(summary.trophyLevel);

    trophyLevel = Number.isFinite(lvl) ? lvl : null;

    log(`Trophy profile retrieved. Level: ${trophyLevel}`);
  } catch (error) {
    warnings.push(
      "Trophy summary could not be retrieved (check PSN privacy settings)."
    );

    log(
      `Trophy summary unavailable: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }

  const gameMap = new Map<string, PsnSyncedGame>();

  try {
    log("Fetching played games");

    const played = await withRetry(
      () => getUserPlayedGames(auth, "me", { limit: 100, offset: 0 }),
      { retries: 2, baseDelayMs: 600 }
    );

    for (const item of played.titles ?? []) {
      const platformSlug: "ps5" | "ps4" =
        String(item.category).toLowerCase().includes("ps5")
          ? "ps5"
          : "ps4";

      const key = `${platformSlug}:${item.name.toLowerCase().trim()}`;

      gameMap.set(key, {
        titleId: String(item.titleId ?? key),
        name: item.name,
        platformSlug,
        playtimeMinutes: parseIsoDurationToMinutes(item.playDuration),
        lastPlayedAt: item.lastPlayedDateTime ?? null,
        playCount: item.playCount ?? null,
        coverUrl: item.imageUrl ?? null,
        trophyProgressPercent: null,
        earnedTrophies: null,
      });
    }

    log(`Played games retrieved: ${gameMap.size}`);
  } catch (error) {
    warnings.push(
      "Played games & playtime endpoint failed or is restricted by privacy settings."
    );

    log(
      `Played games request failed: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }

  try {
    log("Fetching PSN trophy titles");

    const titlesRes = await withRetry(
      () => getUserTitles(auth, "me", { limit: 200 }),
      { retries: 2, baseDelayMs: 600 }
    );

    let titlesAdded = 0;

    for (const t of titlesRes.trophyTitles ?? []) {
      const platformSlug: "ps5" | "ps4" = String(
        t.trophyTitlePlatform
      )
        .toUpperCase()
        .includes("PS5")
        ? "ps5"
        : "ps4";

      const key = `${platformSlug}:${t.trophyTitleName
        .toLowerCase()
        .trim()}`;

      const existing = gameMap.get(key);

      if (existing) {
        existing.titleId = t.npCommunicationId;
        existing.trophyProgressPercent = t.progress;
        existing.earnedTrophies = t.earnedTrophies;

        if (!existing.coverUrl && t.trophyTitleIconUrl) {
          existing.coverUrl = t.trophyTitleIconUrl;
        }
      } else {
        gameMap.set(key, {
          titleId: t.npCommunicationId,
          name: t.trophyTitleName,
          platformSlug,
          playtimeMinutes: 0,
          lastPlayedAt: t.lastUpdatedDateTime ?? null,
          playCount: null,
          coverUrl: t.trophyTitleIconUrl ?? null,
          trophyProgressPercent: t.progress,
          earnedTrophies: t.earnedTrophies,
        });
      }

      titlesAdded++;
    }

    log(`Trophy titles retrieved: ${titlesAdded}`);
  } catch (error) {
    warnings.push(
      "Trophy titles could not be synced from PlayStation Network."
    );

    log(
      `Trophy titles request failed: ${
        error instanceof Error ? error.message : "Unknown error"
      }`
    );
  }

  const achievements: PsnSyncedAchievement[] = [];

  const trophyTitles = Array.from(gameMap.values()).filter(
    (game) => game.titleId && game.trophyProgressPercent !== null
  );

  log(`Starting trophy sync for ${trophyTitles.length} games`);

  // Intentionally sequential for this diagnostic run.
  for (let i = 0; i < trophyTitles.length; i++) {
    const game = trophyTitles[i] as PsnSyncedGame;

    const npServiceName =
      game.platformSlug === "ps4" ? "trophy" : "trophy2";

    log(
      `Fetching trophies ${i + 1}/${trophyTitles.length}: ${game.name}`
    );

    try {
      const [definitions, earned] = await Promise.all([
        getTitleTrophies(auth, game.titleId, "all", {
          npServiceName,
          limit: 1000,
        }),
        getUserTrophiesEarnedForTitle(
          auth,
          "me",
          game.titleId,
          "all",
          {
            npServiceName,
            limit: 1000,
          }
        ),
      ]);

      log(`Trophy responses received: ${game.name}`);

      const earnedById = new Map(
        (earned.trophies ?? []).map((item) => [
          String(item.trophyId),
          item,
        ])
      );

      let gameTrophyCount = 0;

      for (const trophy of definitions.trophies ?? []) {
        const externalId = String(trophy.trophyId);
        const userTrophy = earnedById.get(externalId);

        const rawTier = String(
          trophy.trophyType ?? ""
        ).toLowerCase();

        const tier = [
          "bronze",
          "silver",
          "gold",
          "platinum",
        ].includes(rawTier)
          ? (rawTier as PsnSyncedAchievement["trophyTier"])
          : null;

        if (!tier) continue;

        achievements.push({
          titleId: game.titleId,
          platformSlug: game.platformSlug,
          externalId,
          trophyGroupId: "all",
          title: String(
            trophy.trophyName ?? `Trophy ${externalId}`
          ),
          description: trophy.trophyDetail
            ? String(trophy.trophyDetail)
            : null,
          iconUrl: trophy.trophyIconUrl
            ? String(trophy.trophyIconUrl)
            : null,
          trophyTier: tier,
          isHidden: Boolean(trophy.trophyHidden),
          unlocked: Boolean(userTrophy?.earned),
          unlockedAt: userTrophy?.earnedDateTime
            ? String(userTrophy.earnedDateTime)
            : null,
        });

        gameTrophyCount++;
      }

      log(
        `Processed ${gameTrophyCount} trophies for ${game.name}`
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "PSN request failed";

      warnings.push(
        `Trophy details unavailable for ${game.name}: ${message}`
      );

      log(`Trophy fetch failed for ${game.name}: ${message}`);
    }
  }

  log(
    `PSN data fetch completed. Games: ${gameMap.size}, trophies: ${achievements.length}`
  );

  return {
    onlineId,
    accountId,
    avatarUrl,
    trophyLevel,
    earnedTrophies: null,
    games: Array.from(gameMap.values()),
    achievements,
    warnings,
    refreshedTokens: {
      accessToken,
      refreshToken: newRefreshToken,
      expiresIn,
    },
  };
}