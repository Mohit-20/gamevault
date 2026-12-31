import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const huntingPatchSchema = z.object({
  achievementId: z.string().min(1),
  gameId: z.string().min(1),
  huntingStage: z
    .enum([
      "unassigned",
      "story",
      "missable",
      "collectible",
      "difficulty",
      "multiplayer",
      "post_game",
      "cleanup",
    ])
    .optional(),
  isFlaggedTarget: z.boolean().optional(),
  checklistCompleted: z.boolean().optional(),
  userNote: z.string().max(1000).nullable().optional(),
});

/**
 * GET /api/trophies/hunting?gameId=<id>
 * Returns personal hunting notes (separate from verified user_achievements)
 * and any cached AI guide metadata for the game.
 */
export async function GET(req: NextRequest) {
  const gameId = req.nextUrl.searchParams.get("gameId")?.trim();
  if (!gameId) {
    return NextResponse.json({ error: "gameId is required." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ notes: [], guides: [], mode: "local-demo" });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const [notesRes, guidesRes] = await Promise.all([
    admin
      .from("trophy_hunting_notes")
      .select(
        "achievement_id, game_id, hunting_stage, is_flagged_target, checklist_completed, user_note, updated_at"
      )
      .eq("user_id", user.id)
      .eq("game_id", gameId),
    admin
      .from("achievement_guides")
      .select(
        "achievement_id, game_id, provider, model_name, status, summary, steps, prerequisites, stage, is_missable, difficulty_requirement, contains_spoilers, confidence, verified_facts, ai_inferences, sources, retrieved_at, expires_at"
      )
      .eq("game_id", gameId),
  ]);

  if (notesRes.error) {
    // Gracefully return empty arrays if migration 0006 has not been applied yet.
    return NextResponse.json({
      notes: [],
      guides: [],
      migrationPending: true,
    });
  }

  return NextResponse.json({
    notes: notesRes.data ?? [],
    guides: guidesRes.error ? [] : guidesRes.data ?? [],
    migrationPending: Boolean(guidesRes.error),
  });
}

/**
 * PATCH /api/trophies/hunting
 * Upserts a user's personal hunting stage, target flag, checklist item, or note.
 * NEVER mutates public.user_achievements.
 */
export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = huntingPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      mode: "local-demo",
      note: parsed.data,
    });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const payload: Record<string, unknown> = {
    user_id: user.id,
    achievement_id: parsed.data.achievementId,
    game_id: parsed.data.gameId,
  };
  if (parsed.data.huntingStage !== undefined) {
    payload.hunting_stage = parsed.data.huntingStage;
  }
  if (parsed.data.isFlaggedTarget !== undefined) {
    payload.is_flagged_target = parsed.data.isFlaggedTarget;
  }
  if (parsed.data.checklistCompleted !== undefined) {
    payload.checklist_completed = parsed.data.checklistCompleted;
  }
  if (parsed.data.userNote !== undefined) {
    payload.user_note = parsed.data.userNote;
  }

  const { data, error } = await admin
    .from("trophy_hunting_notes")
    .upsert(payload, { onConflict: "user_id,achievement_id" })
    .select(
      "achievement_id, game_id, hunting_stage, is_flagged_target, checklist_completed, user_note, updated_at"
    )
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Could not save hunting note. Ensure migration 0006 is applied." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true, note: data });
}
