import fs from "fs";
import path from "path";
import type { LocalDatabase } from "@/types/gamevault";
import { createSeedDatabase } from "./seed";

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "gamevault-local.json");

// Records shipped in the original demo seed. Remove only these records during
// migration; retain platform-synced, manually added, and imported user records.
const LEGACY_DEMO_GAME_IDS = new Set([
  "game-elden-ring", "game-astro-bot", "game-gow-ragnarok", "game-forza-5",
  "game-starfield", "game-halo-infinite", "game-baldurs-gate-3", "game-cyberpunk",
  "game-metaphor", "game-alan-wake-2", "game-hellblade-2", "game-ghost-yotei",
]);
const LEGACY_DEMO_USER_GAME_IDS = new Set([
  "ug-alan-wake-ps5", "ug-astro-ps5", "ug-bg3-ps5", "ug-cyberpunk-xsx",
  "ug-elden-ps5", "ug-elden-xsx", "ug-forza-xsx", "ug-ghost-ps5",
  "ug-gow-ps5", "ug-halo-xsx", "ug-hellblade-xsx", "ug-metaphor-ps5",
  "ug-starfield-xsx",
]);
const LEGACY_DEMO_ACHIEVEMENT_IDS = new Set([
  "ach-ab-1", "ach-ab-2", "ach-ab-3", "ach-ab-4", "ach-bg-1", "ach-bg-2",
  "ach-cp-1", "ach-cp-2", "ach-cp-3", "ach-er-1", "ach-er-2", "ach-er-3",
  "ach-er-4", "ach-fh-1", "ach-fh-2", "ach-fh-3", "ach-fh-4", "ach-gw-1",
  "ach-gw-2", "ach-gw-3", "ach-hi-1", "ach-hi-2", "ach-sf-1", "ach-sf-2",
]);
const LEGACY_DEMO_USER_ACHIEVEMENT_IDS = new Set(
  Array.from({ length: 24 }, (_, index) => `ua-${index + 1}`)
);
const LEGACY_DEMO_REVIEW_IDS = new Set(["rev-1", "rev-2"]);

function removeLegacyDemoHistory(db: LocalDatabase): LocalDatabase {
  const removedUserGameIds = new Set(
    db.userGames
      .filter((record) => LEGACY_DEMO_USER_GAME_IDS.has(record.id))
      .map((record) => record.id)
  );
  const removedAchievementIds = new Set(
    db.achievements
      .filter((achievement) => LEGACY_DEMO_ACHIEVEMENT_IDS.has(achievement.id))
      .map((achievement) => achievement.id)
  );

  if (removedUserGameIds.size === 0 && removedAchievementIds.size === 0) return db;

  db.userGames = db.userGames.filter((record) => !removedUserGameIds.has(record.id));
  db.playSessions = db.playSessions.filter(
    (session) => !removedUserGameIds.has(session.userGameId)
  );
  db.playtimeSnapshots = db.playtimeSnapshots.filter(
    (snapshot) => !removedUserGameIds.has(snapshot.userGameId)
  );
  db.achievements = db.achievements.filter(
    (achievement) => !LEGACY_DEMO_ACHIEVEMENT_IDS.has(achievement.id)
  );
  db.userAchievements = db.userAchievements.filter(
    (achievement) =>
      !LEGACY_DEMO_USER_ACHIEVEMENT_IDS.has(achievement.id) &&
      !removedAchievementIds.has(achievement.achievementId) &&
      !removedUserGameIds.has(achievement.userGameId)
  );
  db.reviews = db.reviews.filter((review) => !LEGACY_DEMO_REVIEW_IDS.has(review.id));

  // Keep a master game if a real synced/manual/imported user record still uses it.
  const usedGameIds = new Set(db.userGames.map((record) => record.gameId));
  db.games = db.games.filter(
    (game) => !LEGACY_DEMO_GAME_IDS.has(game.id) || usedGameIds.has(game.id)
  );
  return db;
}

// Global cache in Node.js server process to prevent redundant disk reads
let memoryDb: LocalDatabase | null = null;

function ensureLoaded(): LocalDatabase {
  if (memoryDb) return memoryDb;

  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw) as LocalDatabase;
      if (parsed && parsed.version === 1 && Array.isArray(parsed.games)) {
        memoryDb = removeLegacyDemoHistory(parsed);
        persist(memoryDb);
        return memoryDb;
      }
    }
  } catch {
    // Fall back to a clean local workspace if the local data file is corrupted.
  }

  memoryDb = createSeedDatabase();
  persist(memoryDb);
  return memoryDb;
}

function persist(db: LocalDatabase): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), "utf8");
  } catch {
    // Read-only filesystem (e.g. serverless preview): keep in-memory copy.
  }
}

export function readDb(): LocalDatabase {
  return ensureLoaded();
}

export function mutateDb<T>(mutator: (db: LocalDatabase) => T): T {
  const db = ensureLoaded();
  const result = mutator(db);
  persist(db);
  return result;
}

export function resetDb(): LocalDatabase {
  memoryDb = createSeedDatabase();
  persist(memoryDb);
  return memoryDb;
}
