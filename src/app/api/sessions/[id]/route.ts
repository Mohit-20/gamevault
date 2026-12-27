import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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
