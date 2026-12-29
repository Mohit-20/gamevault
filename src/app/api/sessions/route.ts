import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSessionSchema } from "@/lib/security/validation";
import { localDateKey } from "@/lib/utils";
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
  const timeZone =
    req.headers.get("x-user-timezone")?.trim() ||
    process.env.GAMEVAULT_TIMEZONE?.trim() ||
    undefined;
  const snapshotSource = input.source;

  // --- Supabase mode ---
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();
    const now = new Date().toISOString();

    // Resolve platform_id from the user_game record.
    const { data: userGame, error: ugError } = await admin
      .from("user_games")
      .select("id, game_id, platform_id, session_playtime_minutes, play_count, status, last_played_at")
      .eq("id", input.userGameId)
      .eq("user_id", user.id)
      .single();

    if (ugError || !userGame) {
      return NextResponse.json({ error: "Game record not found." }, { status: 404 });
    }

    // Insert the play session.
    const { data: session, error: sessionError } = await admin
      .from("play_sessions")
      .insert({
        user_id: user.id,
        user_game_id: input.userGameId,
        game_id: input.gameId,
        platform_id: userGame.platform_id,
        started_at: input.startedAt,
        ended_at: input.endedAt ?? now,
        duration_seconds: input.durationSeconds,
        paused_seconds: input.pausedSeconds,
        state: "completed",
        notes: input.notes ?? null,
        source: input.source,
      })
      .select("id")
      .single();

    if (sessionError || !session) {
      console.error("[Sessions] Insert error:", sessionError);
      return NextResponse.json({ error: "Could not save session." }, { status: 500 });
    }

    // Update user_game playtime and status.
    const newSessionMinutes = (userGame.session_playtime_minutes ?? 0) + addedMinutes;
    const newPlayCount = (userGame.play_count ?? 0) + 1;
    const newStatus = userGame.status === "backlog" ? "playing" : userGame.status;

    const { error: updateError } = await admin
      .from("user_games")
      .update({
        session_playtime_minutes: newSessionMinutes,
        play_count: newPlayCount,
        last_played_at: input.endedAt ?? now,
        status: newStatus,
        updated_at: now,
      })
      .eq("id", input.userGameId)
      .eq("user_id", user.id);

    if (updateError) {
      console.error("[Sessions] user_games update error:", updateError);
    }

    // Upsert a playtime snapshot for the session's local calendar day.
    const dateKey = localDateKey(input.startedAt, timeZone);
    const { data: existingSnap } = await admin
      .from("playtime_snapshots")
      .select("id, delta_minutes, total_minutes")
      .eq("user_game_id", input.userGameId)
      .eq("snapshot_date", dateKey)
      .eq("source", snapshotSource)
      .maybeSingle();

    if (existingSnap) {
      await admin
        .from("playtime_snapshots")
        .update({
          delta_minutes: existingSnap.delta_minutes + addedMinutes,
          total_minutes: existingSnap.total_minutes + addedMinutes,
        })
        .eq("id", existingSnap.id);
    } else {
      await admin.from("playtime_snapshots").insert({
        user_id: user.id,
        user_game_id: input.userGameId,
        platform_id: userGame.platform_id,
        snapshot_date: dateKey,
        total_minutes: newSessionMinutes,
        delta_minutes: addedMinutes,
        source: snapshotSource,
      });
    }

    return NextResponse.json({ session: { id: session.id } }, { status: 201 });
  }

  // --- Local demo mode ---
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
    if (userGame.status === "backlog") userGame.status = "playing";
    userGame.updatedAt = new Date().toISOString();

    const dateKey = localDateKey(newSession.startedAt, timeZone);
    const existingSnap = db.playtimeSnapshots.find(
      (s) =>
        s.userGameId === userGame.id &&
        s.snapshotDate === dateKey &&
        s.source === snapshotSource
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
        source: snapshotSource,
      });
    }

    return newSession;
  });

  if (!session) {
    return NextResponse.json({ error: "Game record not found." }, { status: 404 });
  }
  return NextResponse.json({ session }, { status: 201 });
}
