
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  isOpenXblConfigured,
  verifyXboxGamertag,
  XBOX_CAPABILITIES,
} from "@/lib/integrations/xbox";
import { encryptSecret, hasEncryptionKey } from "@/lib/security/crypto";
import { connectXboxSchema } from "@/lib/security/validation";

const SAFE_COLUMNS =
  "id, platform_slug, external_account_id, external_username, avatar_url, status, is_official_api, provider_label, capabilities, last_synced_at, last_error, metadata";

function toSafeAccount(row: {
  id: string;
  platform_slug: string;
  external_account_id: string;
  external_username: string;
  avatar_url: string | null;
  status: string;
  is_official_api: boolean;
  provider_label: string;
  capabilities: Record<string, unknown>;
  last_synced_at: string | null;
  last_error: string | null;
  metadata: Record<string, unknown>;
}) {
  return {
    id: row.id,
    platformSlug: row.platform_slug,
    externalAccountId: row.external_account_id,
    externalUsername: row.external_username,
    avatarUrl: row.avatar_url,
    status: row.status,
    isOfficialApi: row.is_official_api,
    providerLabel: row.provider_label,
    capabilities: row.capabilities,
    lastSyncedAt: row.last_synced_at,
    lastError: row.last_error,
    metadata: row.metadata,
  };
}

async function getAuthenticatedUser() {
  const supabase = await createSupabaseServerClient();

  if (!supabase) return null;

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) return null;

  return user;
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const parsed = connectXboxSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Invalid Xbox connection input.",
      },
      { status: 400 }
    );
  }

  const apiKey =
    parsed.data.apiKey?.trim() || process.env.OPENXBL_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "No OpenXBL API key is configured. Provide one in the form or set OPENXBL_API_KEY in your environment." },
      { status: 503 }
    );
  }

  if (!hasEncryptionKey()) {
    return NextResponse.json(
      { error: "Server encryption is not configured." },
      { status: 503 }
    );
  }

  try {
    const profile = await verifyXboxGamertag(
      parsed.data.gamertag,
      apiKey
    );

    const encryptedCredentials = encryptSecret(
      JSON.stringify({
        apiKey,
        xuid: profile.xuid,
      })
    );

    const admin = createSupabaseAdminClient();

    const { data, error } = await admin
      .from("connected_accounts")
      .upsert(
        {
          user_id: user.id,
          platform_slug: "xbox",
          external_account_id: profile.xuid,
          external_username: profile.gamertag,
          avatar_url: profile.avatarUrl,
          encrypted_credentials: encryptedCredentials,
          status: "connected",
          is_official_api: false,
          provider_label: "OpenXBL (Unofficial read-only)",
          capabilities: XBOX_CAPABILITIES,
          last_error: null,
          metadata: {
            gamerscore: profile.gamerscore,
          },
        },
        { onConflict: "user_id,platform_slug" }
      )
      .select(SAFE_COLUMNS)
      .single();

    if (error || !data) {
      console.error("Xbox connection database error:", error);
      return NextResponse.json(
        { error: "Could not save the Xbox connection." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      account: toSafeAccount(data),
    });
  } catch (error) {
    console.error("Xbox connection error:", error);

    return NextResponse.json(
      { error: "Could not complete the Xbox connection." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  try {
    const admin = createSupabaseAdminClient();

    const { data, error } = await admin
      .from("connected_accounts")
      .update({
        external_account_id: "",
        external_username: "Not connected",
        avatar_url: null,
        encrypted_credentials: null,
        status: "disconnected",
        last_synced_at: null,
        last_error: null,
        metadata: {},
      })
      .eq("user_id", user.id)
      .eq("platform_slug", "xbox")
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error("Xbox disconnect database error:", error);
      return NextResponse.json(
        { error: "Could not disconnect the Xbox account." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      account: data ? toSafeAccount(data) : null,
    });
  } catch (error) {
    console.error("Xbox disconnect error:", error);

    return NextResponse.json(
      { error: "Could not disconnect the Xbox account." },
      { status: 500 }
    );
  }
}
