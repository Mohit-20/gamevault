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

export interface PsnSyncPayload {
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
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
}

/** Exchange NPSSO for tokens and verify the PSN profile. */
export async function verifyAndAuthenticatePsn(npsso: string): Promise<{
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
  refreshToken?: string;
}> {
  const accessCode = await withRetry(() => exchangeNpssoForAccessCode(npsso), {
    retries: 2,
    baseDelayMs: 500,
  });
  const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
  const auth = { accessToken: tokens.accessToken };
  const { profile } = await getProfileFromUserName(auth, "Bucky3488");

  const avatarUrl =
    profile.avatarUrls?.find((a) => a.size === "l")?.avatarUrl ??
    profile.avatarUrls?.[0]?.avatarUrl ??
    null;

  let trophyLevel: number | null = null;
  try {
    const summary = await getUserTrophyProfileSummary(auth, "me");
    const lvl = Number(summary.trophyLevel);
    trophyLevel = Number.isFinite(lvl) ? lvl : null;
  } catch {
    // Trophy summary may be hidden by PSN privacy settings.
  }

  return {
    onlineId: profile.onlineId,
    accountId: profile.accountId,
    avatarUrl,
    trophyLevel,
    refreshToken: tokens.refreshToken,
  };
}

/** Sync played games, playtime, and trophy summaries from PSN. */
export async function syncPsnAccountData(
  creds: PsnStoredCredentials
): Promise<PsnSyncPayload> {
  const warnings: string[] = [];
  let accessToken: string;
  let newRefreshToken: string | undefined = creds.refreshToken;
  let expiresIn = 3600;

  if (creds.refreshToken) {
    try {
      const refreshed = await exchangeRefreshTokenForAuthTokens(creds.refreshToken);
      accessToken = refreshed.accessToken;
      newRefreshToken = refreshed.refreshToken ?? creds.refreshToken;
      expiresIn = refreshed.expiresIn;
    } catch {
      const accessCode = await exchangeNpssoForAccessCode(creds.npsso);
      const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
      accessToken = tokens.accessToken;
      newRefreshToken = tokens.refreshToken;
      expiresIn = tokens.expiresIn;
    }
  } else {
    const accessCode = await exchangeNpssoForAccessCode(creds.npsso);
    const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
    accessToken = tokens.accessToken;
    newRefreshToken = tokens.refreshToken;
    expiresIn = tokens.expiresIn;
  }

  const auth = { accessToken };

  // Resolve profile using the public PSN Online ID. Avoid the previous
  // getProfileFromAccountId(auth, "me") call that returned accountId HTTP 400.
  const { profile } = await getProfileFromUserName(auth, "Bucky3488");
  const onlineId = profile.onlineId;
  const accountId = profile.accountId;

  const avatarUrl =
  profile.avatarUrls?.find((a) => a.size === "l")?.avatarUrl ??
  profile.avatarUrls?.[0]?.avatarUrl ??
  null;

  let trophyLevel: number | null = null;
  try {
    const summary = await getUserTrophyProfileSummary(auth, "me");
    const lvl = Number(summary.trophyLevel);
    trophyLevel = Number.isFinite(lvl) ? lvl : null;
  } catch {
    warnings.push("Trophy summary could not be retrieved (check PSN privacy settings).");
  }

  const gameMap = new Map<string, PsnSyncedGame>();

  try {
    const played = await withRetry(
      () => getUserPlayedGames(auth, "me", { limit: 100, offset: 0 }),
      { retries: 2, baseDelayMs: 600 }
    );
    for (const item of played.titles ?? []) {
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
  } catch {
    warnings.push("Played games & playtime endpoint failed or is restricted by privacy settings.");
  }

  try {
    const titlesRes = await withRetry(
      () => getUserTitles(auth, "me", { limit: 200 }),
      { retries: 2, baseDelayMs: 600 }
    );
    for (const t of titlesRes.trophyTitles ?? []) {
      const platformSlug: "ps5" | "ps4" = String(t.trophyTitlePlatform)
        .toUpperCase()
        .includes("PS5")
        ? "ps5"
        : "ps4";
      const key = `${platformSlug}:${t.trophyTitleName.toLowerCase().trim()}`;
      const existing = gameMap.get(key);
      if (existing) {
        // Trophy endpoints require npCommunicationId (NPWR...), not the
        // played-games endpoint's platform titleId (often CUSA/PPSA...).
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
  } catch {
    warnings.push("Trophy titles could not be synced from PlayStation Network.");
  }

  const achievements: PsnSyncedAchievement[] = [];
  const trophyTitles = gameMap.size ? Array.from(gameMap.values()).filter((g) => g.titleId && g.trophyProgressPercent !== null) : [];
  // Sony exposes trophy definitions and the user's earned state through separate
  // endpoints. Fetch both for each title; failed/hidden titles do not erase prior data.
  for (const game of trophyTitles) {
    const npServiceName = game.platformSlug === "ps4" ? "trophy" : "trophy2";
    try {
      const [definitions, earned] = await Promise.all([
        getTitleTrophies(auth, game.titleId, "all", { npServiceName, limit: 1000 }),
        getUserTrophiesEarnedForTitle(auth, "me", game.titleId, "all", { npServiceName, limit: 1000 }),
      ]);
      const earnedById = new Map((earned.trophies ?? []).map((item) => [String(item.trophyId), item]));
      for (const trophy of definitions.trophies ?? []) {
        const externalId = String(trophy.trophyId);
        const userTrophy = earnedById.get(externalId);
        const rawTier = String(trophy.trophyType ?? "").toLowerCase();
        const tier = ["bronze", "silver", "gold", "platinum"].includes(rawTier) ? rawTier as PsnSyncedAchievement["trophyTier"] : null;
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
          unlockedAt: userTrophy?.earnedDateTime ? String(userTrophy.earnedDateTime) : null,
        });
      }
    } catch (error) {
      warnings.push(`Trophy details unavailable for ${game.name}: ${error instanceof Error ? error.message : "PSN request failed"}`);
    }
  }

  return {
    onlineId,
    accountId,
    avatarUrl,
    trophyLevel,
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
