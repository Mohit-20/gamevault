import { NextRequest, NextResponse } from "next/server";
import { mutateDb } from "@/lib/data/store";
import { PSN_CAPABILITIES, verifyAndAuthenticatePsn } from "@/lib/integrations/psn";
import { encryptSecret, hasEncryptionKey, maskToken } from "@/lib/security/crypto";
import { connectPsnSchema } from "@/lib/security/validation";

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = connectPsnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid NPSSO token." },
      { status: 400 }
    );
  }

  if (!hasEncryptionKey()) {
    return NextResponse.json(
      {
        error:
          "Server ENCRYPTION_KEY is not set in .env.local. Generate a 32-byte key first so your NPSSO token can be encrypted with AES-256-GCM before storage.",
      },
      { status: 503 }
    );
  }

  try {
    const profile = await verifyAndAuthenticatePsn(parsed.data.npsso);
    const encrypted = encryptSecret(
      JSON.stringify({
        npsso: parsed.data.npsso,
        refreshToken: profile.refreshToken,
      })
    );
    const account = mutateDb((db) => {
      db.encryptedCredentials ??= {};
      db.encryptedCredentials.psn = encrypted;
      const conn = db.connectedAccounts.find((c) => c.platformSlug === "psn");
      if (conn) {
        conn.externalAccountId = profile.accountId;
        conn.externalUsername = profile.onlineId;
        conn.avatarUrl = profile.avatarUrl;
        conn.status = "connected";
        conn.isOfficialApi = false;
        conn.providerLabel = "psn-api (Unofficial)";
        conn.capabilities = PSN_CAPABILITIES;
        conn.lastError = null;
        conn.metadata = {
          trophyLevel: profile.trophyLevel,
          maskedToken: maskToken(parsed.data.npsso),
        };
      }
      return conn;
    });

    return NextResponse.json({ ok: true, account });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Unable to authenticate NPSSO token with PlayStation Network.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export async function DELETE() {
  const account = mutateDb((db) => {
    if (db.encryptedCredentials) delete db.encryptedCredentials.psn;
    const conn = db.connectedAccounts.find((c) => c.platformSlug === "psn");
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
