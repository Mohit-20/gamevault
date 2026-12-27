import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { updateUserGameSchema } from "@/lib/security/validation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = updateUserGameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed.", issues: parsed.error.issues }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ error: "Please sign in to update your library." }, { status: 401 });
    }
    const patch = parsed.data;
    const updates: Record<string, unknown> = {};
    if (patch.status !== undefined) updates.status = patch.status;
    if (patch.manualPlaytimeMinutes !== undefined) updates.manual_playtime_minutes = patch.manualPlaytimeMinutes;
    if (patch.personalRating !== undefined) updates.personal_rating = patch.personalRating;
    if (patch.priority !== undefined) updates.priority = patch.priority;
    if (patch.notes !== undefined) updates.notes = patch.notes;
    if (patch.targetMonth !== undefined || patch.targetPriceCents !== undefined) {
      return NextResponse.json({ error: "Backlog target fields are not yet stored in the Supabase library schema." }, { status: 400 });
    }
    if (patch.lastPlayedAt !== undefined) updates.last_played_at = patch.lastPlayedAt;
    if (patch.completedAt !== undefined) updates.completed_at = patch.completedAt;
    if (patch.status === "completed" && patch.completedAt === undefined) updates.completed_at = new Date().toISOString();
    const { data, error } = await supabase
      .from("user_games")
      .update(updates)
      .eq("id", id)
      .eq("user_id", authData.user.id)
      .select("id, user_id, game_id, platform_id, status, synced_playtime_minutes, session_playtime_minutes, manual_playtime_minutes, imported_playtime_minutes, primary_source, last_played_at, completed_at, personal_rating, priority, notes, play_count, is_playtime_incomplete, created_at, updated_at")
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Could not update the library record." }, { status: 500 });
    if (!data) return NextResponse.json({ error: "Library record not found." }, { status: 404 });
    const { data: platform } = await supabase.from("platforms").select("slug").eq("id", data.platform_id).single();
    return NextResponse.json({ userGame: {
      id: data.id, userId: data.user_id, gameId: data.game_id, platformSlug: platform?.slug,
      status: data.status, syncedPlaytimeMinutes: data.synced_playtime_minutes,
      sessionPlaytimeMinutes: data.session_playtime_minutes, manualPlaytimeMinutes: data.manual_playtime_minutes,
      importedPlaytimeMinutes: data.imported_playtime_minutes, primarySource: data.primary_source,
      lastPlayedAt: data.last_played_at, completedAt: data.completed_at, personalRating: data.personal_rating,
      priority: data.priority, notes: data.notes, playCount: data.play_count,
      isPlaytimeIncomplete: data.is_playtime_incomplete, createdAt: data.created_at, updatedAt: data.updated_at,
    } });
  }

  const updated = mutateDb((db) => {
    const rec = db.userGames.find((ug) => ug.id === id);
    if (!rec) return null;
    const patch = parsed.data;
    if (patch.status !== undefined) {
      rec.status = patch.status;
      if (patch.status === "completed" && !rec.completedAt) rec.completedAt = new Date().toISOString();
    }
    if (patch.manualPlaytimeMinutes !== undefined) rec.manualPlaytimeMinutes = patch.manualPlaytimeMinutes;
    if (patch.personalRating !== undefined) rec.personalRating = patch.personalRating;
    if (patch.priority !== undefined) rec.priority = patch.priority;
    if (patch.notes !== undefined) rec.notes = patch.notes;
    if (patch.targetMonth !== undefined) rec.targetMonth = patch.targetMonth;
    if (patch.targetPriceCents !== undefined) rec.targetPriceCents = patch.targetPriceCents;
    if (patch.lastPlayedAt !== undefined) rec.lastPlayedAt = patch.lastPlayedAt;
    if (patch.completedAt !== undefined) rec.completedAt = patch.completedAt;
    rec.updatedAt = new Date().toISOString();
    return rec;
  });
  if (!updated) return NextResponse.json({ error: "Library record not found." }, { status: 404 });
  return NextResponse.json({ userGame: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return NextResponse.json({ error: "Please sign in to remove games." }, { status: 401 });
    }
    const { data, error } = await supabase
      .from("user_games")
      .delete()
      .eq("id", id)
      .eq("user_id", authData.user.id)
      .select("id")
      .maybeSingle();
    if (error) return NextResponse.json({ error: "Could not remove the library record." }, { status: 500 });
    if (!data) return NextResponse.json({ error: "Library record not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  const removed = mutateDb((db) => {
    const idx = db.userGames.findIndex((ug) => ug.id === id);
    if (idx === -1) return false;
    db.userGames.splice(idx, 1);
    return true;
  });
  if (!removed) return NextResponse.json({ error: "Library record not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
