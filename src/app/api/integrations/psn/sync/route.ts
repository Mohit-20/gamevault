import { NextResponse } from "next/server";
import { mutateDb, readDb } from "@/lib/data/store";
import { syncPsnAccountData, type PsnStoredCredentials } from "@/lib/integrations/psn";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { createSyncJobRecord, executeIsolatedSync } from "@/lib/sync/engine";
import { slugify } from "@/lib/utils";

export async function POST() {
  const db = readDb();
  const job = createSyncJobRecord(db.profile.id, "psn", "manual");
  const encrypted = db.encryptedCredentials?.psn;

  const { job: completedJob, logs } = await executeIsolatedSync(job, async () => {
    if (!encrypted) {
      return {
        status: "failed",
        itemsProcessed: 0,
        itemsCreated: 0,
        itemsUpdated: 0,
        warnings: [],
        errorMessage:
          "PlayStation Network is not connected. Add your 64-character NPSSO token in Settings first.",
      };
    }

    const creds = JSON.parse(decryptSecret(encrypted)) as PsnStoredCredentials;
    const payload = await syncPsnAccountData(creds);

    if (payload.refreshedTokens?.refreshToken) {
      mutateDb((draft) => {
        draft.encryptedCredentials ??= {};
        draft.encryptedCredentials.psn = encryptSecret(
          JSON.stringify({
            npsso: creds.npsso,
            refreshToken: payload.refreshedTokens!.refreshToken,
          })
        );
      });
    }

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
            id: `game-psn-${slugify(sg.name)}-${Math.random().toString(36).slice(2, 5)}`,
            slug: slugify(sg.name),
            title: sg.name,
            summary: null,
            coverUrl: sg.coverUrl ?? "/covers/stellar-bot.svg",
            heroUrl: sg.coverUrl ?? "/covers/stellar-bot.svg",
            genres: ["PlayStation"],
            developer: null,
            publisher: null,
            releaseDate: null,
            estimatedHours: null,
            platformSlugs: [sg.platformSlug],
            metadataSource: "psn",
          };
          draft.games.push(game);
        } else if (!game.platformSlugs.includes(sg.platformSlug)) {
          game.platformSlugs.push(sg.platformSlug);
        }

        const existing = draft.userGames.find(
          (ug) => ug.gameId === game!.id && ug.platformSlug === sg.platformSlug
        );
        if (existing) {
          const previousMinutes = existing.syncedPlaytimeMinutes;
          const nextMinutes = Math.max(previousMinutes, sg.playtimeMinutes);
          existing.syncedPlaytimeMinutes = nextMinutes;
          if (nextMinutes > previousMinutes) {
            const snapshotDate = now.slice(0, 10);
            const priorSnapshot = draft.playtimeSnapshots.find(
              (snapshot) => snapshot.userGameId === existing!.id && snapshot.snapshotDate === snapshotDate
            );
            if (priorSnapshot) {
              priorSnapshot.totalMinutes = nextMinutes;
              priorSnapshot.deltaMinutes += nextMinutes - previousMinutes;
            } else {
              draft.playtimeSnapshots.push({
                id: `snap-${existing.id}-${snapshotDate}`,
                userId: existing.userId,
                userGameId: existing.id,
                platformSlug: existing.platformSlug,
                snapshotDate,
                totalMinutes: nextMinutes,
                deltaMinutes: nextMinutes - previousMinutes,
                source: "platform_sync",
              });
            }
          }
          existing.primarySource = "platform_sync";
          if (sg.lastPlayedAt) existing.lastPlayedAt = sg.lastPlayedAt;
          if (sg.playCount !== null) existing.playCount = sg.playCount;
          existing.updatedAt = now;
          updated += 1;
        } else {
          draft.userGames.unshift({
            id: `ug-psn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: draft.profile.id,
            gameId: game.id,
            platformSlug: sg.platformSlug,
            status:
              sg.trophyProgressPercent === 100
                ? "completed"
                : sg.playtimeMinutes > 0
                ? "playing"
                : "backlog",
            syncedPlaytimeMinutes: sg.playtimeMinutes,
            sessionPlaytimeMinutes: 0,
            manualPlaytimeMinutes: 0,
            importedPlaytimeMinutes: 0,
            primarySource: "platform_sync",
            lastPlayedAt: sg.lastPlayedAt,
            completedAt: sg.trophyProgressPercent === 100 ? now : null,
            personalRating: null,
            priority: 3,
            notes: null,
            playCount: sg.playCount,
            isPlaytimeIncomplete: sg.playtimeMinutes === 0,
            createdAt: now,
            updatedAt: now,
          });
          created += 1;
        }
      }

      // Persist individual trophy definitions and earned state. Upsert by the
      // provider's title + platform + trophy id so repeat syncs remain idempotent.
      for (const trophy of payload.achievements) {
        const game = draft.games.find((g) =>
          g.title.toLowerCase().trim() ===
          payload.games.find((sg) => sg.titleId === trophy.titleId)?.name.toLowerCase().trim()
        );
        if (!game) continue;
        const userGame = draft.userGames.find(
          (ug) => ug.gameId === game.id && ug.platformSlug === trophy.platformSlug
        );
        if (!userGame) continue;
        const externalId = `psn:${trophy.platformSlug}:${trophy.titleId}:${trophy.externalId}`;
        let achievement = draft.achievements.find(
          (a) => a.platformSlug === "psn" && a.externalId === externalId
        );
        if (!achievement) {
          achievement = {
            id: `ach-${slugify(externalId)}`,
            gameId: game.id,
            platformSlug: "psn",
            externalId,
            trophyGroupId: trophy.trophyGroupId,
            title: trophy.title,
            description: trophy.description,
            iconUrl: trophy.iconUrl,
            trophyTier: trophy.trophyTier,
            gamerscore: null,
            rarityPercent: null,
            isHidden: trophy.isHidden,
          };
          draft.achievements.push(achievement);
        } else {
          achievement.title = trophy.title;
          achievement.description = trophy.description;
          achievement.iconUrl = trophy.iconUrl;
          achievement.trophyTier = trophy.trophyTier;
          achievement.isHidden = trophy.isHidden;
        }
        const userAchievement = draft.userAchievements.find(
          (ua) => ua.achievementId === achievement!.id && ua.userGameId === userGame.id
        );
        if (userAchievement) {
          userAchievement.unlocked = trophy.unlocked;
          userAchievement.unlockedAt = trophy.unlockedAt;
          userAchievement.source = "platform_sync";
        } else {
          draft.userAchievements.push({
            id: `ua-${slugify(externalId)}`,
            userId: draft.profile.id,
            achievementId: achievement.id,
            userGameId: userGame.id,
            unlocked: trophy.unlocked,
            unlockedAt: trophy.unlockedAt,
            progressPercent: null,
            source: "platform_sync",
          });
        }
      }

      const conn = draft.connectedAccounts.find((c) => c.platformSlug === "psn");
      if (conn) {
        conn.lastSyncedAt = now;
        conn.lastError = payload.warnings[0] ?? null;
        conn.metadata = { ...conn.metadata, trophyLevel: payload.trophyLevel };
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
