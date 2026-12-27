import { NextResponse } from "next/server";
import { resetDb } from "@/lib/data/store";

export async function POST() {
  resetDb();
  return NextResponse.json({ ok: true, message: "Local workspace has been reset." });
}
