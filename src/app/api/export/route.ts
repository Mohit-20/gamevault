import { NextResponse } from "next/server";
import { readDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fetchAllPages } from "@/lib/supabase/paginate";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createSupabaseServerClient();

  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    // Fetch all user data from Supabase for export.
    const [
      profileResult,
      preferencesResult,
      gamesResult,
      userGamesResult,
      playSessionsResult,
      playtimeSnapshotsResult,
      achievementsResult,
      userAchievementsResult,
      reviewsResult,
    ] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).single(),
      supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
      supabase.from("games").select("*"),
      supabase.from("user_games").select("*").eq("user_id", user.id),
      supabase.from("play_sessions").select("*").eq("user_id", user.id).order("started_at", { ascending: false }),
      supabase.from("playtime_snapshots").select("*").eq("user_id", user.id),
      fetchAllPages((from, to) =>
        supabase.from("achievements").select("*").order("id", { ascending: true }).range(from, to)
      ),
      fetchAllPages((from, to) =>
        supabase
          .from("user_achievements")
          .select("*")
          .eq("user_id", user.id)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      supabase.from("reviews").select("*").eq("user_id", user.id),
    ]);

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      application: "GameVault",
      schemaVersion: 1,
      profile: profileResult.data,
      preferences: preferencesResult.data,
      games: gamesResult.data ?? [],
      userGames: userGamesResult.data ?? [],
      playSessions: playSessionsResult.data ?? [],
      playtimeSnapshots: playtimeSnapshotsResult.data ?? [],
      achievements: achievementsResult.data ?? [],
      userAchievements: userAchievementsResult.data ?? [],
      reviews: reviewsResult.data ?? [],
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="gamevault-export-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  }

  // Local demo mode
  const db = readDb();
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    application: "GameVault",
    schemaVersion: db.version,
    profile: db.profile,
    preferences: db.preferences,
    games: db.games,
    userGames: db.userGames,
    playSessions: db.playSessions,
    playtimeSnapshots: db.playtimeSnapshots,
    achievements: db.achievements,
    userAchievements: db.userAchievements,
    reviews: db.reviews,
  };

  return new NextResponse(JSON.stringify(exportPayload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="gamevault-export-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
