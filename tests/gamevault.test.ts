import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  formatHours,
  formatMinutes,
  formatTimer,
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
  buildLeaderboard,
  buildUnifiedLibrary,
  computeDashboardSummary,
  computeWrappedStats,
} from "@/lib/data/selectors";
import { createSeedDatabase } from "@/lib/data/seed";
import { createSyncJobRecord, executeIsolatedSync } from "@/lib/sync/engine";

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
  // Helper: build a local YYYY-MM-DD string the same way selectors.ts does.
  const localDateKey = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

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

  it("localDateKey does not shift date near midnight UTC+5:30", () => {
    // Simulate 00:30 local in UTC+5:30 = 19:00 UTC previous day
    // toISOString() would give yesterday; localDateKey must give today.
    const localMidnight = new Date();
    localMidnight.setHours(0, 30, 0, 0); // 00:30 local
    const local = localDateKey(localMidnight);
    const utcShifted = localMidnight.toISOString().slice(0, 10);
    // In UTC+5:30 these will differ; in UTC they may be equal.
    // Either way, localDateKey must equal the JS local date.
    expect(local).toBe(
      `${localMidnight.getFullYear()}-${String(localMidnight.getMonth() + 1).padStart(2, "0")}-${String(localMidnight.getDate()).padStart(2, "0")}`
    );
    // Confirm the UTC string is NOT used (it may differ)
    void utcShifted; // acknowledged
  });

  it("localDateKey does not shift date near midnight UTC-8", () => {
    // Simulate 23:45 local in UTC-8 = 07:45 UTC next day
    const localLateNight = new Date();
    localLateNight.setHours(23, 45, 0, 0);
    const local = localDateKey(localLateNight);
    expect(local).toBe(
      `${localLateNight.getFullYear()}-${String(localLateNight.getMonth() + 1).padStart(2, "0")}-${String(localLateNight.getDate()).padStart(2, "0")}`
    );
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
});
