import { z } from "zod";

export const platformSlugSchema = z.enum([
  "ps5",
  "ps4",
  "xbox-series-x",
  "xbox-one",
  "pc",
  "switch",
]);

export const gameStatusSchema = z.enum([
  "playing",
  "completed",
  "backlog",
  "wishlist",
  "paused",
  "dropped",
]);

export const dataSourceSchema = z.enum([
  "platform_sync",
  "session_tracker",
  "manual",
  "imported",
]);

export const addGameSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(160),
  summary: z.string().trim().max(2000).nullable().optional(),
  coverUrl: z.string().trim().url().nullable().optional().or(z.literal("")),
  heroUrl: z.string().trim().url().nullable().optional().or(z.literal("")),
  genres: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
  developer: z.string().trim().max(120).nullable().optional(),
  publisher: z.string().trim().max(120).nullable().optional(),
  releaseDate: z.string().trim().max(20).nullable().optional(),
  estimatedHours: z.number().min(0).max(2000).nullable().optional(),
  platformSlug: platformSlugSchema,
  status: gameStatusSchema.default("backlog"),
  manualPlaytimeMinutes: z.number().int().min(0).max(600_000).default(0),
  priority: z.number().int().min(1).max(5).default(3),
  notes: z.string().trim().max(2000).nullable().optional(),
  igdbId: z.number().int().positive().nullable().optional(),
  metadataSource: z.enum(["igdb", "psn", "xbox", "manual"]).default("manual"),
});

export const updateUserGameSchema = z.object({
  status: gameStatusSchema.optional(),
  manualPlaytimeMinutes: z.number().int().min(0).max(600_000).optional(),
  personalRating: z.number().min(0).max(10).nullable().optional(),
  priority: z.number().int().min(1).max(5).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  targetMonth: z.string().trim().max(24).nullable().optional(),
  targetPriceCents: z.number().int().min(0).max(100_000).nullable().optional(),
  lastPlayedAt: z.string().datetime().nullable().optional(),
  completedAt: z.string().datetime().nullable().optional(),
});

export const createSessionSchema = z.object({
  userGameId: z.string().trim().min(1),
  gameId: z.string().trim().min(1),
  platformSlug: platformSlugSchema,
  startedAt: z.string().datetime(),
  endedAt: z.string().datetime().nullable().optional(),
  durationSeconds: z.number().int().min(1).max(86_400 * 7),
  pausedSeconds: z.number().int().min(0).max(86_400 * 7).default(0),
  notes: z.string().trim().max(1500).nullable().optional(),
  source: dataSourceSchema.default("session_tracker"),
});

export const reviewSchema = z.object({
  gameId: z.string().trim().min(1),
  rating: z.number().min(0).max(10),
  headline: z.string().trim().max(140).nullable().optional(),
  body: z.string().trim().max(4000).nullable().optional(),
  containsSpoilers: z.boolean().default(false),
  isPublic: z.boolean().default(true),
});

export const preferencesSchema = z.object({
  theme: z.enum(["light", "dark", "system"]).optional(),
  defaultPlatformSlug: platformSlugSchema.optional(),
  showPlaytimePublicly: z.boolean().optional(),
  showAchievementsPublicly: z.boolean().optional(),
  showActivityPublicly: z.boolean().optional(),
  notifyFriendRequests: z.boolean().optional(),
  notifySyncErrors: z.boolean().optional(),
  notifyAchievements: z.boolean().optional(),
  notifyWeeklyDigest: z.boolean().optional(),
});

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(64).optional(),
  username: z
    .string()
    .trim()
    .min(3)
    .max(32)
    .regex(/^[a-zA-Z0-9_]+$/, "Only letters, numbers, and underscores")
    .optional(),
  bio: z.string().trim().max(300).nullable().optional(),
  visibility: z.enum(["public", "friends", "private"]).optional(),
});

export const connectPsnSchema = z.object({
  npsso: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9]{64}$/, "NPSSO token must be a 64-character alphanumeric string"),
});

export const connectXboxSchema = z.object({
  gamertag: z.string().trim().min(1).max(32),
  apiKey: z.string().trim().min(8).max(200).optional(),
});

export const importPlaytimeRowSchema = z.object({
  title: z.string().trim().min(1).max(160),
  platformSlug: platformSlugSchema,
  playtimeMinutes: z.number().int().min(0).max(600_000),
  status: gameStatusSchema.optional(),
  lastPlayedAt: z.string().nullable().optional(),
});

export const importPayloadSchema = z.object({
  rows: z.array(importPlaytimeRowSchema).min(1).max(500),
});

export const friendActionSchema = z.object({
  action: z.enum(["send", "accept", "decline", "remove"]),
  targetId: z.string().trim().min(1).optional(),
  username: z.string().trim().min(3).max(32).optional(),
});
