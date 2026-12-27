import type { LocalDatabase, Platform } from "@/types/gamevault";
import { PSN_CAPABILITIES } from "@/lib/integrations/psn";
import { XBOX_CAPABILITIES } from "@/lib/integrations/xbox";

/** Static platform catalog only. No sample games or fabricated player history. */
export const SEED_PLATFORMS: Platform[] = [
  { id: "plat-ps5", slug: "ps5", name: "PlayStation 5", shortName: "PS5", manufacturer: "Sony", accentColor: "#0052CC", igdbPlatformId: 167 },
  { id: "plat-ps4", slug: "ps4", name: "PlayStation 4", shortName: "PS4", manufacturer: "Sony", accentColor: "#003791", igdbPlatformId: 48 },
  { id: "plat-xsx", slug: "xbox-series-x", name: "Xbox Series X|S", shortName: "XSX", manufacturer: "Microsoft", accentColor: "#107C41", igdbPlatformId: 169 },
  { id: "plat-xb1", slug: "xbox-one", name: "Xbox One", shortName: "XB1", manufacturer: "Microsoft", accentColor: "#0E6A36", igdbPlatformId: 49 },
  { id: "plat-pc", slug: "pc", name: "PC", shortName: "PC", manufacturer: "Multi", accentColor: "#57534E", igdbPlatformId: 6 },
  { id: "plat-switch", slug: "switch", name: "Nintendo Switch", shortName: "Switch", manufacturer: "Nintendo", accentColor: "#C43A2F", igdbPlatformId: 130 },
];

/** Creates a clean local workspace. Real library entries arrive via sync/import/manual entry. */
export function createSeedDatabase(): LocalDatabase {
  const userId = "local-player";
  return {
    version: 1,
    profile: {
      id: userId,
      username: "player",
      displayName: "GameVault Player",
      email: undefined,
      avatarUrl: null,
      bio: null,
      visibility: "private",
      createdAt: new Date().toISOString(),
    },
    preferences: {
      userId,
      theme: "light",
      defaultPlatformSlug: "ps5",
      showPlaytimePublicly: false,
      showAchievementsPublicly: false,
      showActivityPublicly: false,
      notifyFriendRequests: true,
      notifySyncErrors: true,
      notifyAchievements: false,
      notifyWeeklyDigest: false,
    },
    platforms: SEED_PLATFORMS,
    connectedAccounts: [
      {
        id: "conn-psn",
        userId,
        platformSlug: "psn",
        externalAccountId: "",
        externalUsername: "Not connected",
        avatarUrl: null,
        status: "disconnected",
        isOfficialApi: false,
        providerLabel: "psn-api (Unofficial)",
        capabilities: PSN_CAPABILITIES,
        lastSyncedAt: null,
        lastError: null,
        metadata: {},
      },
      {
        id: "conn-xbox",
        userId,
        platformSlug: "xbox",
        externalAccountId: "",
        externalUsername: "Not connected",
        avatarUrl: null,
        status: "disconnected",
        isOfficialApi: false,
        providerLabel: "OpenXBL (Unofficial read-only)",
        capabilities: XBOX_CAPABILITIES,
        lastSyncedAt: null,
        lastError: null,
        metadata: {},
      },
    ],
    games: [],
    userGames: [],
    playSessions: [],
    playtimeSnapshots: [],
    achievements: [],
    userAchievements: [],
    reviews: [],
    friends: [],
    notifications: [],
    syncJobs: [],
    syncLogs: [],
  };
}
