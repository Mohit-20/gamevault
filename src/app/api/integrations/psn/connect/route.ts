
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  PSN_CAPABILITIES,
  verifyAndAuthenticatePsn,
} from "@/lib/integrations/psn";
import {
  encryptSecret,
  hasEncryptionKey,
  maskToken,
} from "@/lib/security/crypto";
import { connectPsnSchema } from "@/lib/security/validation";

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

  const parsed = connectPsnSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Invalid NPSSO token.",
      },
      { status: 400 }
    );
  }

  if (!hasEncryptionKey()) {
    return NextResponse.json(
      { error: "Server encryption is not configured." },
      { status: 503 }
    );
  }

  // Verify the PSN token before storing anything.
  let profile;

  try {
    profile = await verifyAndAuthenticatePsn(parsed.data.npsso);
  } catch {
    return NextResponse.json(
      { error: "Unable to authenticate with PlayStation Network." },
      { status: 502 }
    );
  }

  try {
    const encryptedCredentials = encryptSecret(
      JSON.stringify({
        npsso: parsed.data.npsso,
        refreshToken: profile.refreshToken,
        onlineId: profile.onlineId,
      })
    );

    const admin = createSupabaseAdminClient();

    const { data, error } = await admin
      .from("connected_accounts")
      .upsert(
        {
          user_id: user.id,
          platform_slug: "psn",
          external_account_id: profile.accountId,
          external_username: profile.onlineId,
          avatar_url: profile.avatarUrl,
          encrypted_credentials: encryptedCredentials,
          status: "connected",
          is_official_api: false,
          provider_label: "psn-api (Unofficial)",
          capabilities: PSN_CAPABILITIES,
          last_error: null,
          metadata: {
            trophyLevel: profile.trophyLevel,
            maskedToken: maskToken(parsed.data.npsso),
          },
        },
        { onConflict: "user_id,platform_slug" }
      )
      .select(SAFE_COLUMNS)
      .single();

    if (error || !data) {
      console.error("PSN connection database error:", error);
      return NextResponse.json(
        { error: "Could not save the PSN connection." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      account: toSafeAccount(data),
    });
  } catch (error) {
    console.error("PSN connection error:", error);

    return NextResponse.json(
      { error: "Could not complete the PSN connection." },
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
      .eq("platform_slug", "psn")
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error("PSN disconnect database error:", error);
      return NextResponse.json(
        { error: "Could not disconnect the PSN account." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      account: data ? toSafeAccount(data) : null,
    });
  } catch (error) {
    console.error("PSN disconnect error:", error);

    return NextResponse.json(
      { error: "Could not disconnect the PSN account." },
      { status: 500 }
    );
  }
}
