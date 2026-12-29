import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { reviewSchema } from "@/lib/security/validation";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = reviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const input = parsed.data;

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
    const { data: review, error } = await admin
      .from("reviews")
      .upsert(
        {
          user_id: user.id,
          game_id: input.gameId,
          rating: input.rating,
          headline: input.headline ?? null,
          body: input.body ?? null,
          contains_spoilers: input.containsSpoilers,
          is_public: input.isPublic,
        },
        { onConflict: "user_id,game_id" }
      )
      .select("id, user_id, game_id, rating, headline, body, contains_spoilers, is_public, updated_at")
      .single();

    if (error || !review) {
      console.error("[Reviews] upsert error:", error);
      return NextResponse.json({ error: "Could not save review." }, { status: 500 });
    }

    return NextResponse.json({
      review: {
        id: review.id,
        userId: review.user_id,
        gameId: review.game_id,
        rating: review.rating,
        headline: review.headline,
        body: review.body,
        containsSpoilers: review.contains_spoilers,
        isPublic: review.is_public,
        updatedAt: review.updated_at,
      },
    });
  }

  // --- Local demo mode ---
  const review = mutateDb((db) => {
    const existing = db.reviews.find((r) => r.gameId === input.gameId);
    const now = new Date().toISOString();
    if (existing) {
      existing.rating = input.rating;
      existing.headline = input.headline ?? null;
      existing.body = input.body ?? null;
      existing.containsSpoilers = input.containsSpoilers;
      existing.isPublic = input.isPublic;
      existing.updatedAt = now;
      return existing;
    }
    const created = {
      id: `rev-${Date.now()}`,
      userId: db.profile.id,
      gameId: input.gameId,
      rating: input.rating,
      headline: input.headline ?? null,
      body: input.body ?? null,
      containsSpoilers: input.containsSpoilers,
      isPublic: input.isPublic,
      updatedAt: now,
    };
    db.reviews.unshift(created);
    return created;
  });

  return NextResponse.json({ review });
}
