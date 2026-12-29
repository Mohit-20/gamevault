import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { localDateKey } from "@/lib/utils";

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const timeZone =
    req.headers.get("x-user-timezone")?.trim() ||
    process.env.GAMEVAULT_TIMEZONE?.trim() ||
    undefined;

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

    // Fetch the session first to get duration and date for playtime & snapshot rollback.
    const { data: session, error: fetchError } = await admin
      .from("play_sessions")
      .select("id, user_game_id, duration_seconds, started_at, ended_at, source")
      .eq("id", id)
      .eq("user_id", user.id)
      .single();

    if (fetchError || !session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    const { error: deleteError } = await admin
      .from("play_sessions")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (deleteError) {
      return NextResponse.json({ error: "Could not delete session." }, { status: 500 });
    }

    const removedMinutes = Math.max(1, Math.round(session.duration_seconds / 60));

    // Roll back session playtime on the user_game record.
    if (session.source === "session_tracker") {
      const { data: ug } = await admin
        .from("user_games")
        .select("session_playtime_minutes")
        .eq("id", session.user_game_id)
        .eq("user_id", user.id)
        .single();

      if (ug) {
        await admin
          .from("user_games")
          .update({
            session_playtime_minutes: Math.max(0, (ug.session_playtime_minutes ?? 0) - removedMinutes),
            updated_at: new Date().toISOString(),
          })
          .eq("id", session.user_game_id)
          .eq("user_id", user.id);
      }
    }

    // Roll back the corresponding playtime_snapshots row so deleted sessions
    // never leave ghost activity on calendar/trend charts.
    if (session.source === "session_tracker" || session.source === "manual") {
      const dateKey = localDateKey(session.started_at, timeZone);
      const { data: snap } = await admin
        .from("playtime_snapshots")
        .select("id, delta_minutes, total_minutes")
        .eq("user_id", user.id)
        .eq("user_game_id", session.user_game_id)
        .eq("snapshot_date", dateKey)
        .eq("source", session.source)
        .maybeSingle();

      if (snap) {
        const nextDelta = Math.max(0, snap.delta_minutes - removedMinutes);
        if (nextDelta === 0) {
          await admin
            .from("playtime_snapshots")
            .delete()
            .eq("id", snap.id)
            .eq("user_id", user.id);
        } else {
          await admin
            .from("playtime_snapshots")
            .update({
              delta_minutes: nextDelta,
              total_minutes: Math.max(0, snap.total_minutes - removedMinutes),
            })
            .eq("id", snap.id)
            .eq("user_id", user.id);
        }
      }
    }

    return NextResponse.json({ ok: true });
  }

  // --- Local demo mode ---
  const removed = mutateDb((db) => {
    const idx = db.playSessions.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    const ses = db.playSessions[idx]!;
    const removedMinutes = Math.max(1, Math.round(ses.durationSeconds / 60));
    const ug = db.userGames.find((u) => u.id === ses.userGameId);
    if (ug && ses.source === "session_tracker") {
      ug.sessionPlaytimeMinutes = Math.max(
        0,
        ug.sessionPlaytimeMinutes - removedMinutes
      );
    }
    if (ses.source === "session_tracker" || ses.source === "manual") {
      const dateKey = localDateKey(ses.startedAt, timeZone);
      const snapIdx = db.playtimeSnapshots.findIndex(
        (s) =>
          s.userGameId === ses.userGameId &&
          s.snapshotDate === dateKey &&
          s.source === ses.source
      );
      if (snapIdx !== -1) {
        const snap = db.playtimeSnapshots[snapIdx]!;
        const nextDelta = Math.max(0, snap.deltaMinutes - removedMinutes);
        if (nextDelta === 0) {
          db.playtimeSnapshots.splice(snapIdx, 1);
        } else {
          snap.deltaMinutes = nextDelta;
          snap.totalMinutes = Math.max(0, snap.totalMinutes - removedMinutes);
        }
      }
    }
    db.playSessions.splice(idx, 1);
    return true;
  });

  if (!removed) {
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
