export type DataSource =
  | "platform_sync"
  | "session_tracker"
  | "manual"
  | "imported";

export type GameStatus =
  | "playing"
  | "completed"
  | "backlog"
  | "wishlist"
  | "paused"
  | "dropped";

export type TrophyTier = "bronze" | "silver" | "gold" | "platinum";

export type PlatformSlug =
  | "ps5"
  | "ps4"
  | "xbox-series-x"
  | "xbox-one"
  | "pc"
  | "switch";

export type ConnectorSlug = "psn" | "xbox";

export type ThemePreference = "light" | "dark" | "system";

export type ProfileVisibility = "public" | "friends" | "private";

export type FriendshipStatus = "pending" | "accepted" | "declined" | "blocked";

export type SyncStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "partial"
  | "failed";

export type ConnectionStatus =
  | "connected"
  | "expired"
  | "error"
  | "disconnected";

export interface Platform {
  id: string;
  slug: PlatformSlug;
  name: string;
  shortName: string;
  manufacturer: string;
  accentColor: string;
  igdbPlatformId?: number | null;
}

export interface Profile {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  avatarUrl: string | null;
  bio: string | null;
  visibility: ProfileVisibility;
  createdAt: string;
}

export interface UserPreferences {
  userId: string;
  theme: ThemePreference;
  defaultPlatformSlug: PlatformSlug;
  showPlaytimePublicly: boolean;
  showAchievementsPublicly: boolean;
  showActivityPublicly: boolean;
  notifyFriendRequests: boolean;
  notifySyncErrors: boolean;
  notifyAchievements: boolean;
  notifyWeeklyDigest: boolean;
}

export interface ConnectorCapabilities {
  profile: boolean;
  trophyOrAchievementList: boolean;
  achievementUnlockDates: boolean;
  playedGamesList: boolean;
  playtime: "supported" | "partial" | "unavailable";
  historicalPlaytimeTimeline: boolean;
  notes: string;
}

export interface ConnectedAccountSafe {
  id: string;
  userId: string;
  platformSlug: ConnectorSlug;
  externalAccountId: string;
  externalUsername: string;
  avatarUrl: string | null;
  status: ConnectionStatus;
  isOfficialApi: boolean;
  providerLabel: string;
  capabilities: ConnectorCapabilities;
  lastSyncedAt: string | null;
  lastError: string | null;
  metadata: Record<string, unknown>;
}

export interface Game {
  id: string;
  slug: string;
  title: string;
  summary: string | null;
  coverUrl: string | null;
  heroUrl: string | null;
  genres: string[];
  developer: string | null;
  publisher: string | null;
  releaseDate: string | null;
  estimatedHours: number | null;
  platformSlugs: PlatformSlug[];
  metadataSource: "igdb" | "psn" | "xbox" | "manual";
  igdbId?: number | null;
  storyline?: string | null;
  screenshots?: string[];
  themes?: string[];
  gameModes?: string[];
  playerPerspectives?: string[];
  ageRatings?: string[];
  franchise?: string | null;
  collection?: string | null;
  platformNames?: string[];
  igdbRating?: number | null;
  igdbRatingCount?: number | null;
  igdbAggregatedRating?: number | null;
  igdbAggregatedRatingCount?: number | null;
  metadataFetchedAt?: string | null;
  accentColor?: string;
}

export interface UserGame {
  id: string;
  userId: string;
  gameId: string;
  platformSlug: PlatformSlug;
  status: GameStatus;
  syncedPlaytimeMinutes: number;
  sessionPlaytimeMinutes: number;
  manualPlaytimeMinutes: number;
  importedPlaytimeMinutes: number;
  primarySource: DataSource;
  lastPlayedAt: string | null;
  completedAt: string | null;
  personalRating: number | null;
  priority: number; // 1 = highest, 5 = lowest
  notes: string | null;
  playCount: number | null;
  isPlaytimeIncomplete: boolean;
  /** Aggregate platform score fields when the connector exposes them. */
  platformScoreEarned?: number | null;
  platformScoreTotal?: number | null;
  targetMonth?: string | null;
  targetPriceCents?: number | null;
  updatedAt: string;
  createdAt: string;
}

export interface PlaySession {
  id: string;
  userId: string;
  userGameId: string;
  gameId: string;
  platformSlug: PlatformSlug;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  pausedSeconds: number;
  state: "active" | "paused" | "completed";
  notes: string | null;
  source: DataSource;
}

export interface PlaytimeSnapshot {
  id: string;
  userId: string;
  userGameId: string;
  platformSlug: PlatformSlug;
  snapshotDate: string; // YYYY-MM-DD
  totalMinutes: number;
  deltaMinutes: number;
  source: DataSource;
}

export interface Achievement {
  id: string;
  gameId: string;
  platformSlug: ConnectorSlug;
  externalId: string;
  trophyGroupId: string;
  title: string;
  description: string | null;
  iconUrl: string | null;
  trophyTier: TrophyTier | null; // PSN only
  gamerscore: number | null; // Xbox only
  rarityPercent: number | null;
  isHidden: boolean;
}

export interface UserAchievement {
  id: string;
  userId: string;
  achievementId: string;
  userGameId: string;
  unlocked: boolean;
  unlockedAt: string | null;
  progressPercent: number | null;
  source: DataSource;
}

export interface Review {
  id: string;
  userId: string;
  gameId: string;
  rating: number;
  headline: string | null;
  body: string | null;
  containsSpoilers: boolean;
  isPublic: boolean;
  updatedAt: string;
}

export interface FriendProfileSummary {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  visibility: ProfileVisibility;
  friendshipId: string | null;
  friendshipStatus: FriendshipStatus | "none" | "incoming";
  stats?: {
    totalPlaytimeMinutes: number;
    gamesCompleted: number;
    psTrophies: { bronze: number; silver: number; gold: number; platinum: number };
    xboxGamerscore: number;
    monthlyMinutes: number;
  };
}

export interface LeaderboardEntry {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  periodMonth: string;
  playtimeMinutes: number;
  gamesCompleted: number;
  psTrophiesUnlocked: number;
  xboxGamerscoreGained: number;
  verifiedOnly: boolean;
  isCurrentUser?: boolean;
}

export interface SyncJob {
  id: string;
  userId: string;
  platformSlug: ConnectorSlug | "igdb";
  mode: "initial" | "incremental" | "manual" | "scheduled";
  status: SyncStatus;
  itemsProcessed: number;
  itemsCreated: number;
  itemsUpdated: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SyncLog {
  id: string;
  syncJobId: string;
  level: "info" | "warn" | "error";
  message: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

/** Hydrated master game entry combining multiple platform records */
export interface UnifiedGameEntry {
  game: Game;
  records: UserGame[];
  totalPlaytimeMinutes: number;
  sourceBreakdown: Record<DataSource, number>;
  lastPlayedAt: string | null;
  primaryStatus: GameStatus;
  review: Review | null;
  psTrophyProgress: {
    earned: number;
    total: number;
    bronze: number;
    silver: number;
    gold: number;
    platinum: number;
  } | null;
  xboxAchievementProgress: {
    unlocked: number;
    total: number;
    gamerscoreEarned: number;
    gamerscoreTotal: number;
  } | null;
}

/** Full workspace state persisted in Local Demo Mode */
export interface LocalDatabase {
  version: number;
  profile: Profile;
  preferences: UserPreferences;
  platforms: Platform[];
  connectedAccounts: ConnectedAccountSafe[];
  /** Encrypted provider credentials; never include this field in API responses. */
  encryptedCredentials?: Partial<Record<ConnectorSlug, string>>;
  games: Game[];
  userGames: UserGame[];
  playSessions: PlaySession[];
  playtimeSnapshots: PlaytimeSnapshot[];
  achievements: Achievement[];
  userAchievements: UserAchievement[];
  reviews: Review[];
  friends: FriendProfileSummary[];
  notifications: NotificationItem[];
  syncJobs: SyncJob[];
  syncLogs: SyncLog[];
}

export interface ActiveSessionDraft {
  gameId: string;
  userGameId: string;
  platformSlug: PlatformSlug;
  startedAt: string;
  accumulatedSeconds: number;
  lastResumedAt: string | null;
  state: "active" | "paused";
  notes: string;
}

export interface AppBootstrapMeta {
  mode: "supabase" | "local-demo";
  igdbConfigured: boolean;
  psnAvailable: boolean;
  openXblConfigured: boolean;
}
