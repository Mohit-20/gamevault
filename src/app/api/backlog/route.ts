import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDb, readDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const backlogPatchSchema = z.object({
  userGameId: z.string().min(1),
  priority: z.number().int().min(1).max(5).optional(),
  status: z
    .enum(["playing", "completed", "backlog", "wishlist", "paused", "dropped"])
    .optional(),
  estimatedHours: z.number().min(0).max(2000).nullable().optional(),
  targetMonth: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .nullable()
    .optional(),
  notes: z.string().max(1000).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).optional(),
});

export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    const db = readDb();
    return NextResponse.json({
      items: db.userGames.map((ug) => ({
        user_game_id: ug.id,
        priority: ug.priority,
        estimated_hours:
          db.games.find((g) => g.id === ug.gameId)?.estimatedHours ?? null,
        target_month: ug.targetMonth ?? null,
        notes: ug.notes ?? null,
        sort_order: 0,
      })),
      mode: "local-demo",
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
  const { data, error } = await admin
    .from("backlog")
    .select("user_game_id, priority, estimated_hours, target_month, notes, sort_order, updated_at")
    .eq("user_id", user.id)
    .order("sort_order", { ascending: true });

  if (error) {
    return NextResponse.json({ error: "Could not load backlog metadata." }, { status: 500 });
  }

  return NextResponse.json({ items: data ?? [], mode: "supabase" });
}

export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = backlogPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { userGameId, priority, status, estimatedHours, targetMonth, notes, sortOrder } =
    parsed.data;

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
    const { data: owned, error: ownedErr } = await admin
      .from("user_games")
      .select("id, priority, status")
      .eq("id", userGameId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (ownedErr || !owned) {
      return NextResponse.json({ error: "Library record not found." }, { status: 404 });
    }

    if (status !== undefined || priority !== undefined) {
      const ugPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (status !== undefined) {
        ugPatch.status = status;
        if (status === "completed") ugPatch.completed_at = new Date().toISOString();
      }
      if (priority !== undefined) ugPatch.priority = priority;
      await admin
        .from("user_games")
        .update(ugPatch)
        .eq("id", userGameId)
        .eq("user_id", user.id);
    }

    const backlogPayload: Record<string, unknown> = {
      user_id: user.id,
      user_game_id: userGameId,
      priority: priority ?? owned.priority ?? 3,
    };
    if (estimatedHours !== undefined) backlogPayload.estimated_hours = estimatedHours;
    if (targetMonth !== undefined) backlogPayload.target_month = targetMonth;
    if (notes !== undefined) backlogPayload.notes = notes;
    if (sortOrder !== undefined) backlogPayload.sort_order = sortOrder;

    const { data: saved, error: upsertErr } = await admin
      .from("backlog")
      .upsert(backlogPayload, { onConflict: "user_game_id" })
      .select("user_game_id, priority, estimated_hours, target_month, notes, sort_order, updated_at")
      .single();

    if (upsertErr) {
      return NextResponse.json({ error: "Could not save backlog details." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, item: saved });
  }

  // Local demo mode fallback
  let found = false;
  mutateDb((db) => {
    const ug = db.userGames.find((item) => item.id === userGameId);
    if (!ug) return;
    found = true;
    if (priority !== undefined) ug.priority = priority;
    if (status !== undefined) {
      ug.status = status;
      if (status === "completed") ug.completedAt = new Date().toISOString();
    }
    if (targetMonth !== undefined) ug.targetMonth = targetMonth;
    if (notes !== undefined) ug.notes = notes;
    ug.updatedAt = new Date().toISOString();
  });

  if (!found) {
    return NextResponse.json({ error: "Library record not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
