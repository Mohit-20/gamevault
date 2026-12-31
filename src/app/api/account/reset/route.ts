import { NextResponse } from "next/server";
import { resetDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST() {
  const supabase = await createSupabaseServerClient();

  // --- Supabase mode ---
  // Deletes ONLY the authenticated user's owned data in safe FK order.
  // Preserves auth.users, profiles, user_preferences, shared game/achievement
  // catalogs, and all other users' records.
  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      );
    }

    const admin = createSupabaseAdminClient();

    try {
      const steps: Array<{ table: string; deleteFn: () => PromiseLike<{ error: unknown }> }> = [
        {
          table: "sync_logs",
          deleteFn: () => admin.from("sync_logs").delete().eq("user_id", user.id),
        },
        {
          table: "sync_jobs",
          deleteFn: () => admin.from("sync_jobs").delete().eq("user_id", user.id),
        },
        {
          table: "notifications",
          deleteFn: () => admin.from("notifications").delete().eq("user_id", user.id),
        },
        {
          table: "reviews",
          deleteFn: () => admin.from("reviews").delete().eq("user_id", user.id),
        },
        {
          table: "user_achievements",
          deleteFn: () => admin.from("user_achievements").delete().eq("user_id", user.id),
        },
        {
          table: "playtime_snapshots",
          deleteFn: () => admin.from("playtime_snapshots").delete().eq("user_id", user.id),
        },
        {
          table: "play_sessions",
          deleteFn: () => admin.from("play_sessions").delete().eq("user_id", user.id),
        },
        {
          table: "backlog",
          deleteFn: () => admin.from("backlog").delete().eq("user_id", user.id),
        },
        {
          table: "wishlist",
          deleteFn: () => admin.from("wishlist").delete().eq("user_id", user.id),
        },
        {
          table: "leaderboard_entries",
          deleteFn: () => admin.from("leaderboard_entries").delete().eq("user_id", user.id),
        },
        {
          table: "friendships",
          deleteFn: () =>
            admin
              .from("friendships")
              .delete()
              .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`),
        },
        {
          table: "user_ai_providers",
          deleteFn: () => admin.from("user_ai_providers").delete().eq("user_id", user.id),
        },
        {
          table: "connected_accounts",
          deleteFn: () => admin.from("connected_accounts").delete().eq("user_id", user.id),
        },
        {
          table: "user_games",
          deleteFn: () => admin.from("user_games").delete().eq("user_id", user.id),
        },
      ];

      for (const step of steps) {
        const { error } = await step.deleteFn();
        if (error) {
          console.error(`[Account Reset] Failed clearing ${step.table}:`, error);
          return NextResponse.json(
            { error: `Could not clear ${step.table}.` },
            { status: 500 }
          );
        }
      }

      return NextResponse.json({
        ok: true,
        message:
          "Your GameVault data has been cleared. Your authentication account and profile were preserved.",
      });
    } catch (error) {
      console.error("[Account Reset] Unexpected error:", error);
      return NextResponse.json(
        { error: "Could not reset your GameVault data." },
        { status: 500 }
      );
    }
  }

  // --- Local demo mode ---
  resetDb();
  return NextResponse.json({ ok: true, message: "Local workspace has been reset." });
}
