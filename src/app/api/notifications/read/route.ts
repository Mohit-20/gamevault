import { NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";

export async function POST() {
  mutateDb((db) => {
    for (const n of db.notifications) {
      n.isRead = true;
    }
  });
  return NextResponse.json({ ok: true });
}
