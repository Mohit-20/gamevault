import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { preferencesSchema, profileUpdateSchema } from "@/lib/security/validation";

export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const payload = body as { preferences?: unknown; profile?: unknown };

  const result = mutateDb((db) => {
    if (payload.preferences) {
      const p = preferencesSchema.safeParse(payload.preferences);
      if (!p.success) return { error: p.error.issues };
      Object.assign(db.preferences, p.data);
    }
    if (payload.profile) {
      const pr = profileUpdateSchema.safeParse(payload.profile);
      if (!pr.success) return { error: pr.error.issues };
      Object.assign(db.profile, pr.data);
    }
    return { profile: db.profile, preferences: db.preferences };
  });

  if ("error" in result) {
    return NextResponse.json({ error: "Validation failed.", issues: result.error }, { status: 400 });
  }

  return NextResponse.json(result);
}
