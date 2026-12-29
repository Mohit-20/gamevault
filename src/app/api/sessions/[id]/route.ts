import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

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

    // Fetch the session first to get duration for playtime rollback.
    const { data: session, error: fetchError } = await admin
      .from("play_sessions")
      .select("id, user_game_id, duration_seconds, source")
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

    // Roll back session playtime on the user_game record.
    if (session.source === "session_tracker") {
      const removedMinutes = Math.max(1, Math.round(session.duration_seconds / 60));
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

    return NextResponse.json({ ok: true });
  }

  // --- Local demo mode ---
  const removed = mutateDb((db) => {
    const idx = db.playSessions.findIndex((s) => s.id === id);
    if (idx === -1) return false;
    const ses = db.playSessions[idx]!;
    const ug = db.userGames.find((u) => u.id === ses.userGameId);
    if (ug && ses.source === "session_tracker") {
      ug.sessionPlaytimeMinutes = Math.max(
        0,
        ug.sessionPlaytimeMinutes - Math.max(1, Math.round(ses.durationSeconds / 60))
      );
    }
    db.playSessions.splice(idx, 1);
    return true;
  });

  if (!removed) {
    return NextResponse.json({ error: "Session not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
