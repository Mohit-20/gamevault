import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import {
  isOpenXblConfigured,
  verifyXboxGamertag,
  XBOX_CAPABILITIES,
} from "@/lib/integrations/xbox";
import { encryptSecret, hasEncryptionKey } from "@/lib/security/crypto";
import { connectXboxSchema } from "@/lib/security/validation";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = connectXboxSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid Xbox connection input." },
      { status: 400 }
    );
  }

  const hasKey = Boolean(parsed.data.apiKey?.trim()) || isOpenXblConfigured();
  if (!hasKey) {
    return NextResponse.json(
      {
        error:
          "No OpenXBL API key configured. Provide a key from xbl.io or set OPENXBL_API_KEY in .env.local. Microsoft does not offer a public official Xbox consumer API.",
      },
      { status: 503 }
    );
  }

  try {
    const profile = await verifyXboxGamertag(
      parsed.data.gamertag,
      parsed.data.apiKey
    );

    const account = mutateDb((db) => {
      if (parsed.data.apiKey && hasEncryptionKey()) {
        db.encryptedCredentials ??= {};
        db.encryptedCredentials.xbox = encryptSecret(
          JSON.stringify({ apiKey: parsed.data.apiKey, xuid: profile.xuid })
        );
      }
      const conn = db.connectedAccounts.find((c) => c.platformSlug === "xbox");
      if (conn) {
        conn.externalAccountId = profile.xuid;
        conn.externalUsername = profile.gamertag;
        conn.avatarUrl = profile.avatarUrl;
        conn.status = "connected";
        conn.isOfficialApi = false;
        conn.providerLabel = "OpenXBL (Unofficial read-only)";
        conn.capabilities = XBOX_CAPABILITIES;
        conn.lastError = null;
        conn.metadata = { gamerscore: profile.gamerscore };
      }
      return conn;
    });

    return NextResponse.json({ ok: true, account });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to verify Xbox gamertag via OpenXBL.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function DELETE() {
  const account = mutateDb((db) => {
    if (db.encryptedCredentials) delete db.encryptedCredentials.xbox;
    const conn = db.connectedAccounts.find((c) => c.platformSlug === "xbox");
    if (conn) {
      conn.externalAccountId = "";
      conn.externalUsername = "Not connected";
      conn.avatarUrl = null;
      conn.status = "disconnected";
      conn.lastSyncedAt = null;
      conn.lastError = null;
      conn.metadata = {};
    }
    return conn;
  });
  return NextResponse.json({ ok: true, account });
}
