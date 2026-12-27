import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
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
