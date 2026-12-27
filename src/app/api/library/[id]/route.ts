import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { updateUserGameSchema } from "@/lib/security/validation";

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
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const updated = mutateDb((db) => {
    const rec = db.userGames.find((ug) => ug.id === id);
    if (!rec) return null;
    const patch = parsed.data;
    if (patch.status !== undefined) {
      rec.status = patch.status;
      if (patch.status === "completed" && !rec.completedAt) {
        rec.completedAt = new Date().toISOString();
      }
    }
    if (patch.manualPlaytimeMinutes !== undefined) {
      rec.manualPlaytimeMinutes = patch.manualPlaytimeMinutes;
    }
    if (patch.personalRating !== undefined) {
      rec.personalRating = patch.personalRating;
    }
    if (patch.priority !== undefined) {
      rec.priority = patch.priority;
    }
    if (patch.notes !== undefined) {
      rec.notes = patch.notes;
    }
    if (patch.targetMonth !== undefined) {
      rec.targetMonth = patch.targetMonth;
    }
    if (patch.targetPriceCents !== undefined) {
      rec.targetPriceCents = patch.targetPriceCents;
    }
    if (patch.lastPlayedAt !== undefined) {
      rec.lastPlayedAt = patch.lastPlayedAt;
    }
    if (patch.completedAt !== undefined) {
      rec.completedAt = patch.completedAt;
    }
    rec.updatedAt = new Date().toISOString();
    return rec;
  });

  if (!updated) {
    return NextResponse.json({ error: "Library record not found." }, { status: 404 });
  }
  return NextResponse.json({ userGame: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const removed = mutateDb((db) => {
    const idx = db.userGames.findIndex((ug) => ug.id === id);
    if (idx === -1) return false;
    db.userGames.splice(idx, 1);
    return true;
  });

  if (!removed) {
    return NextResponse.json({ error: "Library record not found." }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
