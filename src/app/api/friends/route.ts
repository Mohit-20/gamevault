import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { friendActionSchema } from "@/lib/security/validation";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = friendActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed.", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { action, targetId, username } = parsed.data;

  const friends = mutateDb((db) => {
    if (action === "accept" && targetId) {
      const f = db.friends.find((x) => x.id === targetId);
      if (f) f.friendshipStatus = "accepted";
    } else if (action === "decline" && targetId) {
      const f = db.friends.find((x) => x.id === targetId);
      if (f) f.friendshipStatus = "declined";
    } else if (action === "remove" && targetId) {
      db.friends = db.friends.filter((x) => x.id !== targetId);
    } else if (action === "send" && username) {
      const clean = username.toLowerCase().replace(/^@/, "");
      const exists = db.friends.some((f) => f.username.toLowerCase() === clean);
      if (!exists) {
        db.friends.push({
          id: `friend-${Date.now()}`,
          username: clean,
          displayName: username.replace(/^@/, ""),
          avatarUrl: null,
          visibility: "public",
          friendshipId: `fr-${Date.now()}`,
          friendshipStatus: "pending",
          stats: {
            totalPlaytimeMinutes: 0,
            gamesCompleted: 0,
            psTrophies: { bronze: 0, silver: 0, gold: 0, platinum: 0 },
            xboxGamerscore: 0,
            monthlyMinutes: 0,
          },
        });
      }
    }
    return db.friends;
  });

  return NextResponse.json({ friends });
}
