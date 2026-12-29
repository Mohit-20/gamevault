import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { preferencesSchema, profileUpdateSchema } from "@/lib/security/validation";

export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = body as { preferences?: unknown; profile?: unknown };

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

    if (payload.preferences) {
      const p = preferencesSchema.safeParse(payload.preferences);
      if (!p.success) {
        return NextResponse.json({ error: "Validation failed.", issues: p.error.issues }, { status: 400 });
      }

      const prefPatch: Record<string, unknown> = {};
      if (p.data.theme !== undefined) prefPatch.theme = p.data.theme;
      if (p.data.defaultPlatformSlug !== undefined) prefPatch.default_platform_slug = p.data.defaultPlatformSlug;
      if (p.data.showPlaytimePublicly !== undefined) prefPatch.show_playtime_publicly = p.data.showPlaytimePublicly;
      if (p.data.showAchievementsPublicly !== undefined) prefPatch.show_achievements_publicly = p.data.showAchievementsPublicly;
      if (p.data.showActivityPublicly !== undefined) prefPatch.show_activity_publicly = p.data.showActivityPublicly;
      if (p.data.notifyFriendRequests !== undefined) prefPatch.notify_friend_requests = p.data.notifyFriendRequests;
      if (p.data.notifySyncErrors !== undefined) prefPatch.notify_sync_errors = p.data.notifySyncErrors;
      if (p.data.notifyAchievements !== undefined) prefPatch.notify_achievements = p.data.notifyAchievements;
      if (p.data.notifyWeeklyDigest !== undefined) prefPatch.notify_weekly_digest = p.data.notifyWeeklyDigest;

      if (Object.keys(prefPatch).length > 0) {
        const { error } = await admin
          .from("user_preferences")
          .update(prefPatch)
          .eq("user_id", user.id);

        if (error) {
          console.error("[Preferences] update error:", error);
          return NextResponse.json({ error: "Could not save preferences." }, { status: 500 });
        }
      }
    }

    if (payload.profile) {
      const pr = profileUpdateSchema.safeParse(payload.profile);
      if (!pr.success) {
        return NextResponse.json({ error: "Validation failed.", issues: pr.error.issues }, { status: 400 });
      }

      const profilePatch: Record<string, unknown> = {};
      if (pr.data.displayName !== undefined) profilePatch.display_name = pr.data.displayName;
      if (pr.data.username !== undefined) profilePatch.username = pr.data.username;
      if (pr.data.bio !== undefined) profilePatch.bio = pr.data.bio;
      if (pr.data.visibility !== undefined) profilePatch.visibility = pr.data.visibility;

      if (Object.keys(profilePatch).length > 0) {
        const { error } = await admin
          .from("profiles")
          .update(profilePatch)
          .eq("id", user.id);

        if (error) {
          console.error("[Preferences] profile update error:", error);
          return NextResponse.json({ error: "Could not save profile." }, { status: 500 });
        }
      }
    }

    return NextResponse.json({ ok: true });
  }

  // --- Local demo mode ---
  const result = mutateDb((db) => {
    if (payload.preferences) {
      const p = preferencesSchema.safeParse(payload.preferences);
      if (!p.success) return { error: p.error.issues };
      Object.assign(db.preferences, p.data);
    }
    if (payload.profile) {
      const pr = profileUpdateSchema.safeParse(payload.profile);
      if (!pr.success) return { error: pr.error.issues };
      Object.assign(db.profile, pr.data);
    }
    return { profile: db.profile, preferences: db.preferences };
  });

  if ("error" in result) {
    return NextResponse.json({ error: "Validation failed.", issues: result.error }, { status: 400 });
  }

  return NextResponse.json(result);
}
