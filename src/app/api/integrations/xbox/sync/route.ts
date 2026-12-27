import { NextResponse } from "next/server";
import { mutateDb, readDb } from "@/lib/data/store";
import { syncXboxTitlesViaOpenXbl } from "@/lib/integrations/xbox";
import { decryptSecret } from "@/lib/security/crypto";
import { createSyncJobRecord, executeIsolatedSync } from "@/lib/sync/engine";
import { slugify } from "@/lib/utils";

export async function POST() {
  const db = readDb();
  const job = createSyncJobRecord(db.profile.id, "xbox", "manual");
  const conn = db.connectedAccounts.find((c) => c.platformSlug === "xbox");

  const { job: completedJob, logs } = await executeIsolatedSync(job, async () => {
    if (!conn || conn.status !== "connected" || !conn.externalAccountId) {
      return {
        status: "failed",
        itemsProcessed: 0,
        itemsCreated: 0,
        itemsUpdated: 0,
        warnings: [],
        errorMessage:
          "Xbox Live is not connected. Connect with your Gamertag + OpenXBL key in Settings first, or use manual entry / CSV import.",
      };
    }

    let apiKeyOverride: string | undefined;
    const encrypted = db.encryptedCredentials?.xbox;
    if (encrypted) {
      const parsed = JSON.parse(decryptSecret(encrypted)) as { apiKey?: string };
      apiKeyOverride = parsed.apiKey;
    }

    const payload = await syncXboxTitlesViaOpenXbl(
      conn.externalAccountId,
      apiKeyOverride
    );

    let created = 0;
    let updated = 0;
    const now = new Date().toISOString();

    mutateDb((draft) => {
      for (const sg of payload.games) {
        let game = draft.games.find(
          (g) => g.title.toLowerCase().trim() === sg.name.toLowerCase().trim()
        );
        if (!game) {
          game = {
            id: `game-xb-${slugify(sg.name)}-${Math.random().toString(36).slice(2, 5)}`,
            slug: slugify(sg.name),
            title: sg.name,
            summary: null,
            coverUrl: sg.coverUrl ?? "/covers/halo-ring.svg",
            heroUrl: sg.coverUrl ?? "/covers/halo-ring.svg",
            genres: ["Xbox"],
            developer: null,
            publisher: null,
            releaseDate: null,
            estimatedHours: null,
            platformSlugs: [sg.platformSlug],
            metadataSource: "xbox",
          };
          draft.games.push(game);
        } else if (!game.platformSlugs.includes(sg.platformSlug)) {
          game.platformSlugs.push(sg.platformSlug);
        }

        const existing = draft.userGames.find(
          (ug) => ug.gameId === game!.id && ug.platformSlug === sg.platformSlug
        );
        if (existing) {
          if (sg.lastPlayedAt) {
            existing.lastPlayedAt = sg.lastPlayedAt;
            if (existing.status === "backlog") existing.status = "playing";
          }
          // Update only the Xbox-sourced component when OpenXBL returned a
          // valid MinutesPlayed stat. Keep session/manual/imported minutes intact.
          // A missing stat must not erase a previously saved Xbox playtime value.
          if (sg.playtimeMinutes !== null) {
            existing.syncedPlaytimeMinutes = sg.playtimeMinutes;
            existing.isPlaytimeIncomplete = false;
          }
          existing.platformScoreEarned = sg.gamerscoreEarned;
          existing.platformScoreTotal = sg.gamerscoreTotal;
          existing.updatedAt = now;
          updated += 1;
        } else {
          draft.userGames.unshift({
            id: `ug-xb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: draft.profile.id,
            gameId: game.id,
            platformSlug: sg.platformSlug,
            status: sg.lastPlayedAt ? "playing" : "backlog",
            syncedPlaytimeMinutes: sg.playtimeMinutes ?? 0,
            sessionPlaytimeMinutes: 0,
            manualPlaytimeMinutes: 0,
            importedPlaytimeMinutes: 0,
            primarySource: "platform_sync",
            lastPlayedAt: sg.lastPlayedAt,
            completedAt: null,
            personalRating: null,
            priority: 3,
            notes: null,
            playCount: null,
            isPlaytimeIncomplete: sg.isPlaytimeIncomplete,
            platformScoreEarned: sg.gamerscoreEarned,
            platformScoreTotal: sg.gamerscoreTotal,
            createdAt: now,
            updatedAt: now,
          });
          created += 1;
        }
      }

      // Persist real achievement definitions and unlock state from OpenXBL.
      for (const item of payload.achievements) {
        const syncedGame = payload.games.find((g) => g.titleId === item.titleId);
        if (!syncedGame) continue;
        const game = draft.games.find((g) => g.title.toLowerCase().trim() === syncedGame.name.toLowerCase().trim());
        if (!game) continue;
        const userGame = draft.userGames.find((ug) => ug.gameId === game.id && ug.platformSlug === syncedGame.platformSlug);
        if (!userGame) continue;
        const externalId = `xbox:${item.titleId}:${item.externalId}`;
        let achievement = draft.achievements.find((a) => a.platformSlug === "xbox" && a.externalId === externalId);
        if (!achievement) {
          achievement = {
            id: `ach-${slugify(externalId)}`,
            gameId: game.id,
            platformSlug: "xbox",
            externalId,
            trophyGroupId: "base",
            title: item.title,
            description: item.description,
            iconUrl: item.iconUrl,
            trophyTier: null,
            gamerscore: item.gamerscore,
            rarityPercent: null,
            isHidden: item.isHidden,
          };
          draft.achievements.push(achievement);
        } else {
          achievement.title = item.title;
          achievement.description = item.description;
          achievement.iconUrl = item.iconUrl;
          achievement.gamerscore = item.gamerscore;
          achievement.isHidden = item.isHidden;
        }
        const userAchievement = draft.userAchievements.find((ua) => ua.achievementId === achievement!.id && ua.userGameId === userGame.id);
        if (userAchievement) {
          userAchievement.unlocked = item.unlocked;
          userAchievement.unlockedAt = item.unlockedAt;
          userAchievement.source = "platform_sync";
        } else {
          draft.userAchievements.push({
            id: `ua-${slugify(externalId)}`,
            userId: draft.profile.id,
            achievementId: achievement.id,
            userGameId: userGame.id,
            unlocked: item.unlocked,
            unlockedAt: item.unlockedAt,
            progressPercent: null,
            source: "platform_sync",
          });
        }
      }

      const c = draft.connectedAccounts.find((x) => x.platformSlug === "xbox");
      if (c) {
        c.lastSyncedAt = now;
        c.lastError = null;
      }
    });

    return {
      status: payload.warnings.length > 0 ? "partial" : "succeeded",
      itemsProcessed: payload.games.length,
      itemsCreated: created,
      itemsUpdated: updated,
      warnings: payload.warnings,
      errorMessage: null,
    };
  });

  mutateDb((draft) => {
    draft.syncJobs.unshift(completedJob);
    draft.syncLogs.unshift(...logs);
  });

  return NextResponse.json(
    { job: completedJob, logs },
    { status: completedJob.status === "failed" ? 400 : 200 }
  );
}
