import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  formatHours,
  formatMinutes,
  formatTimer,
  getSafeNextPath,
  localDateKey,
  parseIsoDurationToMinutes,
} from "@/lib/utils";
import { decryptSecret, encryptSecret, maskToken } from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  addGameSchema,
  connectPsnSchema,
  createSessionSchema,
} from "@/lib/security/validation";
import { parsePlaytimeCsv } from "@/lib/integrations/xbox";
import {
  buildDailyActivityItems,
  buildLeaderboard,
  buildUnifiedLibrary,
  computeDashboardSummary,
  computeWrappedStats,
} from "@/lib/data/selectors";
import { createSeedDatabase } from "@/lib/data/seed";
import { createSyncJobRecord, executeIsolatedSync } from "@/lib/sync/engine";
import { chunkArray, classifySyncError, dedupeByKey } from "@/lib/sync/jobs";
import { fetchAllPages } from "@/lib/supabase/paginate";

describe("Playtime & Duration Formatting", () => {
  it("parses Sony PSN ISO-8601 durations accurately", () => {
    expect(parseIsoDurationToMinutes("PT42H15M30S")).toBe(2536);
    expect(parseIsoDurationToMinutes("PT125M")).toBe(125);
    expect(parseIsoDurationToMinutes("PT2H")).toBe(120);
    expect(parseIsoDurationToMinutes("PT45S")).toBe(1);
    expect(parseIsoDurationToMinutes(null)).toBe(0);
    expect(parseIsoDurationToMinutes("invalid")).toBe(0);
  });

  it("formats minutes, hours, and live timers cleanly", () => {
    expect(formatMinutes(0)).toBe("0m");
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(120)).toBe("2h");
    expect(formatMinutes(135)).toBe("2h 15m");
    expect(formatHours(6420)).toBe("107h");
    expect(formatHours(90)).toBe("1.5h");
    expect(formatTimer(3661)).toBe("01:01:01");
  });
});

describe("Security & Credential Encryption", () => {
  const originalKey = process.env.ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  afterEach(() => {
    process.env.ENCRYPTION_KEY = originalKey;
  });

  it("encrypts and decrypts NPSSO tokens with AES-256-GCM", () => {
    const sample = JSON.stringify({ npsso: "a".repeat(64) });
    const encrypted = encryptSecret(sample);
    expect(encrypted).not.toContain("aaaa");
    expect(encrypted.split(":")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(sample);
  });

  it("rejects tampered ciphertext", () => {
    const encrypted = encryptSecret("sensitive-token");
    const [iv, tag, data] = encrypted.split(":");
    const tampered = `${iv}:${tag}:${data!.slice(0, -2)}ZZ`;
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("masks tokens safely for display", () => {
    expect(maskToken("1234567890abcdef")).toBe("1234••••cdef");
    expect(maskToken("short")).toBe("••••••••");
  });

  it("enforces sliding-window rate limits", () => {
    const key = `test-${Date.now()}`;
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 10_000).allowed).toBe(false);
  });
});

describe("Input Validation (Zod v4)", () => {
  it("validates NPSSO 64-character format strictly", () => {
    expect(connectPsnSchema.safeParse({ npsso: "a".repeat(64) }).success).toBe(true);
    expect(connectPsnSchema.safeParse({ npsso: "too-short" }).success).toBe(false);
    expect(connectPsnSchema.safeParse({ npsso: "!".repeat(64) }).success).toBe(false);
  });

  it("validates addGame and createSession payloads", () => {
    expect(
      addGameSchema.safeParse({
        title: "Hades II",
        platformSlug: "pc",
        status: "playing",
        manualPlaytimeMinutes: 120,
      }).success
    ).toBe(true);
    expect(
      addGameSchema.safeParse({ title: "", platformSlug: "ps5" }).success
    ).toBe(false);
    expect(
      createSessionSchema.safeParse({
        userGameId: "ug-1",
        gameId: "game-1",
        platformSlug: "ps5",
        startedAt: new Date().toISOString(),
        durationSeconds: 3600,
      }).success
    ).toBe(true);
  });
});

describe("CSV Playtime Import (Xbox Fallback)", () => {
  it("parses CSV with headers, quotes, and platform normalization", () => {
    const csv = `title,platform,playtime_minutes,status
"Elden Ring",PS5,6420,completed
Forza Horizon 5,Xbox Series X,2220,playing
InvalidRow,pc,-5,backlog
Starfield,xbox,1800,paused`;
    const rows = parsePlaytimeCsv(csv);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      title: "Elden Ring",
      platformSlug: "ps5",
      playtimeMinutes: 6420,
      status: "completed",
    });
    expect(rows[1]?.platformSlug).toBe("xbox-series-x");
    expect(rows[2]?.platformSlug).toBe("xbox-series-x");
  });
});

describe("Unified Library, Accuracy & Analytics", () => {
  it("localDateKey matches today regardless of UTC offset", () => {
    const now = new Date();
    const local = localDateKey(now);
    // Must be a valid YYYY-MM-DD
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Must equal what JS considers the local date
    expect(local).toBe(
      `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    );
  });

  it("localDateKey resolves UTC timestamps correctly in Asia/Kolkata (UTC+5:30)", () => {
    // 2026-12-26T19:30:00Z is Sunday 2026-12-27 01:00 IST.
    expect(localDateKey("2026-12-26T19:30:00.000Z", "Asia/Kolkata")).toBe("2026-12-27");
    // 2026-12-26T17:00:00Z is Saturday 2026-12-26 22:30 IST.
    expect(localDateKey("2026-12-26T17:00:00.000Z", "Asia/Kolkata")).toBe("2026-12-26");
  });

  it("localDateKey resolves UTC timestamps correctly in America/Los_Angeles (UTC-8)", () => {
    // 2026-12-27T07:45:00Z is Saturday 2026-12-26 23:45 PST.
    expect(localDateKey("2026-12-27T07:45:00.000Z", "America/Los_Angeles")).toBe("2026-12-26");
    // Bare YYYY-MM-DD strings must never shift across timezones.
    expect(localDateKey("2026-12-26", "America/Los_Angeles")).toBe("2026-12-26");
  });

  it("buildDailyActivityItems avoids double-counting play_sessions and matching snapshots", () => {
    const items = buildDailyActivityItems(
      {
        userGames: [
          {
            id: "ug-1",
            userId: "u-1",
            gameId: "g-1",
            platformSlug: "ps5",
            status: "playing",
            syncedPlaytimeMinutes: 600,
            sessionPlaytimeMinutes: 90,
            manualPlaytimeMinutes: 0,
            importedPlaytimeMinutes: 0,
            primarySource: "platform_sync",
            lastPlayedAt: "2026-12-26T17:00:00.000Z",
            completedAt: null,
            personalRating: null,
            priority: 3,
            notes: null,
            playCount: 1,
            isPlaytimeIncomplete: false,
            updatedAt: "2026-12-26T17:00:00.000Z",
            createdAt: "2026-12-20T00:00:00.000Z",
          },
        ],
        playSessions: [
          {
            id: "ses-1",
            userId: "u-1",
            userGameId: "ug-1",
            gameId: "g-1",
            platformSlug: "ps5",
            startedAt: "2026-12-26T19:00:00.000Z", // 2026-12-27 in IST
            endedAt: "2026-12-26T20:30:00.000Z",
            durationSeconds: 5400, // 90 min
            pausedSeconds: 0,
            state: "completed",
            notes: null,
            source: "session_tracker",
          },
        ],
        playtimeSnapshots: [
          // Matching session_tracker snapshot (must NOT be double-counted!)
          {
            id: "snap-1",
            userId: "u-1",
            userGameId: "ug-1",
            platformSlug: "ps5",
            snapshotDate: "2026-12-27",
            totalMinutes: 90,
            deltaMinutes: 90,
            source: "session_tracker",
          },
          // Independent platform_sync delta (MUST be included!)
          {
            id: "snap-2",
            userId: "u-1",
            userGameId: "ug-1",
            platformSlug: "ps5",
            snapshotDate: "2026-12-26",
            totalMinutes: 600,
            deltaMinutes: 120,
            source: "platform_sync",
          },
        ],
      },
      "Asia/Kolkata"
    );

    const total = items.reduce((sum, item) => sum + item.minutes, 0);
    expect(total).toBe(210); // 90m session + 120m platform_sync delta (NOT 300m!)
    expect(items.find((i) => i.source === "session_tracker")?.date).toBe("2026-12-27");
    expect(items.find((i) => i.source === "platform_sync")?.date).toBe("2026-12-26");
  });

  it("validates login next redirect paths safely", () => {
    expect(getSafeNextPath("/library")).toBe("/library");
    expect(getSafeNextPath("/analytics?range=30")).toBe("/analytics?range=30");
    expect(getSafeNextPath("https://evil.com")).toBe("/");
    expect(getSafeNextPath("//evil.com")).toBe("/");
    expect(getSafeNextPath("/\\evil.com")).toBe("/");
    expect(getSafeNextPath("/auth/login")).toBe("/");
    expect(getSafeNextPath(null)).toBe("/");
  });

  it("starts with no fabricated games or player history", () => {
    const db = createSeedDatabase();
    expect(db.games).toHaveLength(0);
    expect(db.userGames).toHaveLength(0);
    expect(db.playSessions).toHaveLength(0);
    expect(db.playtimeSnapshots).toHaveLength(0);
    expect(db.achievements).toHaveLength(0);
    expect(buildUnifiedLibrary(db)).toHaveLength(0);
  });

  it("keeps platform trophy and gamerscore totals at zero until real sync data exists", () => {
    const db = createSeedDatabase();
    const summary = computeDashboardSummary(db);
    expect(summary.psTrophies.total).toBe(0);
    expect(summary.psTrophies.available).toBe(0);
    expect(summary.xboxStats.gamerscoreEarned).toBe(0);
    expect(summary.xboxStats.gamerscoreTotal).toBe(0);
    expect(computeWrappedStats(db).mostPlayedGame).toBeNull();
    expect(buildLeaderboard(db)[0]?.playtimeMinutes).toBe(0);
  });
});

describe("Synchronization Engine Isolation", () => {
  it("catches connector failures cleanly without throwing", async () => {
    const job = createSyncJobRecord("user-1", "psn", "manual");
    const { job: finished, logs } = await executeIsolatedSync(job, async () => {
      throw new Error("Sony NPSSO expired");
    });
    expect(finished.status).toBe("failed");
    expect(finished.errorMessage).toBe("Sony NPSSO expired");
    expect(logs.some((l) => l.level === "error")).toBe(true);
  });

  it("records partial syncs with warnings", async () => {
    const job = createSyncJobRecord("user-1", "xbox", "manual");
    const { job: finished, logs } = await executeIsolatedSync(job, async () => ({
      status: "partial",
      itemsProcessed: 4,
      itemsCreated: 2,
      itemsUpdated: 2,
      warnings: ["Playtime unavailable for 2 titles"],
      errorMessage: null,
    }));
    expect(finished.status).toBe("partial");
    expect(finished.itemsCreated).toBe(2);
    expect(logs.some((l) => l.level === "warn")).toBe(true);
  });

  it("classifies sync errors into auth, rate_limit, timeout, and api", () => {
    expect(classifySyncError(new Error("OpenXBL API key was rejected (401)")).kind).toBe("auth");
    expect(classifySyncError(new Error("Sony NPSSO expired")).kind).toBe("auth");
    expect(classifySyncError(new Error("OpenXBL rate limit reached (429)")).kind).toBe("rate_limit");
    expect(classifySyncError(new Error("Request timed out")).kind).toBe("timeout");
    expect(classifySyncError(new Error("OpenXBL request failed with status 502")).kind).toBe("api");
  });

  it("chunks and deduplicates bulk upsert payloads safely", () => {
    expect(chunkArray([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(
      dedupeByKey(
        [
          { id: "a", v: 1 },
          { id: "b", v: 2 },
          { id: "a", v: 3 },
        ],
        (x) => x.id
      )
    ).toEqual([
      { id: "a", v: 3 },
      { id: "b", v: 2 },
    ]);
  });

  it("paginates past Supabase PostgREST 1,000-row limit", async () => {
    const dataset = Array.from({ length: 1250 }, (_, i) => ({ id: i }));
    const res = await fetchAllPages(async (from, to) => ({
      data: dataset.slice(from, to + 1),
      error: null,
    }));
    expect(res.error).toBeNull();
    expect(res.truncated).toBe(false);
    expect(res.data).toHaveLength(1250);
  });
});
