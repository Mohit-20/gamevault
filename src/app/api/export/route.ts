import { NextResponse } from "next/server";
import { readDb } from "@/lib/data/store";

export const dynamic = "force-dynamic";

export async function GET() {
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
