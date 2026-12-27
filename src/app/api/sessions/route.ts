import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSessionSchema } from "@/lib/security/validation";
import type { PlaySession } from "@/types/gamevault";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;
  const addedMinutes = Math.max(1, Math.round(input.durationSeconds / 60));

  const session = mutateDb((db) => {
    const userGame = db.userGames.find((ug) => ug.id === input.userGameId);
    if (!userGame) return null;

    const newSession: PlaySession = {
      id: `ses-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: db.profile.id,
      userGameId: input.userGameId,
      gameId: input.gameId,
      platformSlug: input.platformSlug,
      startedAt: input.startedAt,
      endedAt: input.endedAt ?? new Date().toISOString(),
      durationSeconds: input.durationSeconds,
      pausedSeconds: input.pausedSeconds,
      state: "completed",
      notes: input.notes ?? null,
      source: input.source,
    };
    db.playSessions.unshift(newSession);

    userGame.sessionPlaytimeMinutes += addedMinutes;
    userGame.playCount = (userGame.playCount ?? 0) + 1;
    userGame.lastPlayedAt = newSession.endedAt;
    if (userGame.status === "backlog") {
      userGame.status = "playing";
    }
    userGame.updatedAt = new Date().toISOString();

    const dateKey = (newSession.endedAt ?? newSession.startedAt).slice(0, 10);
    const existingSnap = db.playtimeSnapshots.find(
      (s) =>
        s.userGameId === userGame.id &&
        s.snapshotDate === dateKey &&
        s.source === "session_tracker"
    );
    if (existingSnap) {
      existingSnap.deltaMinutes += addedMinutes;
      existingSnap.totalMinutes += addedMinutes;
    } else {
      db.playtimeSnapshots.push({
        id: `snap-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        userId: db.profile.id,
        userGameId: userGame.id,
        platformSlug: input.platformSlug,
        snapshotDate: dateKey,
        totalMinutes:
          userGame.syncedPlaytimeMinutes +
          userGame.sessionPlaytimeMinutes +
          userGame.manualPlaytimeMinutes +
          userGame.importedPlaytimeMinutes,
        deltaMinutes: addedMinutes,
        source: "session_tracker",
      });
    }

    return newSession;
  });

  if (!session) {
    return NextResponse.json({ error: "Game record not found." }, { status: 404 });
  }
  return NextResponse.json({ session }, { status: 201 });
}
