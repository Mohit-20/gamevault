import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { testAiProviderConnection } from "@/lib/ai/engine";
import {
  decryptSecret,
  encryptSecret,
  hasEncryptionKey,
  maskToken,
} from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type {
  UserAiProviderSafe,
  UserAiProvidersState,
  UserAiProviderSlug,
} from "@/lib/ai/types";

const providerEnum = z.enum(["gemini", "groq"]);

const aiActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    provider: providerEnum,
    apiKey: z.string().trim().min(1).optional(),
  }),
  z.object({
    action: z.literal("save"),
    provider: providerEnum,
    apiKey: z.string().trim().min(8, "API key looks too short.").max(512),
    modelName: z.string().trim().max(100).nullable().optional(),
    setDefault: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("set_default"),
    provider: providerEnum,
  }),
]);

function mapSafeRow(row: Record<string, unknown>): UserAiProviderSafe {
  return {
    provider: row.provider as UserAiProviderSlug,
    modelName: row.model_name ? String(row.model_name) : null,
    keyHint: String(row.key_hint ?? "••••••••"),
    status: (row.status as UserAiProviderSafe["status"]) ?? "connected",
    isDefault: Boolean(row.is_default),
    lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function buildProvidersState(
  rows: Array<Record<string, unknown>>
): UserAiProvidersState {
  let gemini: UserAiProviderSafe | null = null;
  let groq: UserAiProviderSafe | null = null;
  let defaultProvider: UserAiProviderSlug | null = null;

  for (const row of rows) {
    const mapped = mapSafeRow(row);
    if (mapped.provider === "gemini") gemini = mapped;
    if (mapped.provider === "groq") groq = mapped;
    if (mapped.isDefault) defaultProvider = mapped.provider;
  }

  // Fallback default if a single provider exists without is_default flagged yet.
  if (!defaultProvider) {
    if (gemini) {
      defaultProvider = "gemini";
      gemini.isDefault = true;
    } else if (groq) {
      defaultProvider = "groq";
      groq.isDefault = true;
    }
  }

  return { gemini, groq, defaultProvider };
}

async function fetchUserSafeState(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  userId: string
): Promise<{
  state: UserAiProvidersState;
  migrationPending: boolean;
}> {
  const { data, error } = await admin
    .from("user_ai_providers_safe")
    .select(
      "provider, model_name, key_hint, status, is_default, last_tested_at, last_error, updated_at"
    )
    .eq("user_id", userId);

  if (error) {
    return {
      state: { gemini: null, groq: null, defaultProvider: null },
      migrationPending: true,
    };
  }

  return {
    state: buildProvidersState((data ?? []) as Array<Record<string, unknown>>),
    migrationPending: false,
  };
}

/**
 * GET /api/integrations/ai
 * Returns independent metadata for both Gemini and Groq plus defaultProvider.
 * NEVER returns raw or encrypted API keys.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      providers: { gemini: null, groq: null, defaultProvider: null },
      encryptionReady: hasEncryptionKey(),
      mode: "local-demo",
    });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const { state, migrationPending } = await fetchUserSafeState(admin, user.id);

  return NextResponse.json({
    providers: state,
    encryptionReady: hasEncryptionKey(),
    migrationPending,
    mode: "supabase",
  });
}

/**
 * POST /api/integrations/ai
 * - action="test": tests the entered key OR the specified provider's saved encrypted key.
 * - action="save": encrypts & upserts ONLY the specified provider (onConflict: user_id,provider).
 * - action="set_default": switches defaultProvider among configured providers without re-entering keys.
 */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = aiActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { error: "Sign in with Supabase configured to save personal AI credentials securely." },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rate = checkRateLimit(`ai-config:${user.id}`, 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const admin = createSupabaseAdminClient();

  if (parsed.data.action === "set_default") {
    const target = parsed.data.provider;
    const { data: existing } = await admin
      .from("user_ai_providers")
      .select("id, provider")
      .eq("user_id", user.id)
      .eq("provider", target)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { error: `Configure ${target === "gemini" ? "Google Gemini" : "Groq"} before setting it as default.` },
        { status: 400 }
      );
    }

    // Clear existing default first to satisfy partial unique index, then set the target.
    await admin
      .from("user_ai_providers")
      .update({ is_default: false })
      .eq("user_id", user.id);

    const { error: setErr } = await admin
      .from("user_ai_providers")
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .eq("provider", target);

    if (setErr) {
      return NextResponse.json(
        {
          error:
            "Could not update default provider. Ensure migration 0009_multi_ai_providers.sql has been applied in Supabase.",
        },
        { status: 500 }
      );
    }

    const { state } = await fetchUserSafeState(admin, user.id);
    return NextResponse.json({ ok: true, providers: state });
  }

  if (parsed.data.action === "test") {
    let keyToTest = parsed.data.apiKey?.trim() ?? "";

    // Test the specific provider's saved encrypted key when no new key was entered.
    if (!keyToTest) {
      const { data: saved } = await admin
        .from("user_ai_providers")
        .select("encrypted_api_key, provider")
        .eq("user_id", user.id)
        .eq("provider", parsed.data.provider)
        .maybeSingle();

      if (!saved?.encrypted_api_key) {
        return NextResponse.json(
          { error: `Enter a ${parsed.data.provider === "gemini" ? "Gemini" : "Groq"} API key to test the connection.` },
          { status: 400 }
        );
      }

      try {
        keyToTest = decryptSecret(String(saved.encrypted_api_key));
      } catch {
        return NextResponse.json(
          { error: "Stored API key could not be decrypted. Please replace it." },
          { status: 500 }
        );
      }
    }

    const result = await testAiProviderConnection(parsed.data.provider, keyToTest);
    const nowIso = new Date().toISOString();

    // Update status/last_tested_at only for that specific provider row when testing saved credentials.
    if (!parsed.data.apiKey) {
      await admin
        .from("user_ai_providers")
        .update({
          status: result.ok ? "connected" : "error",
          last_tested_at: nowIso,
          last_error: result.ok ? null : result.message,
        })
        .eq("user_id", user.id)
        .eq("provider", parsed.data.provider);
    }

    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  }

  // --- action === "save" ---
  if (!hasEncryptionKey()) {
    return NextResponse.json(
      {
        error:
          "Server encryption key (ENCRYPTION_KEY) is not configured. Ask the administrator to set ENCRYPTION_KEY in the server environment.",
      },
      { status: 503 }
    );
  }

  // Verify the key works live before persisting.
  const testResult = await testAiProviderConnection(
    parsed.data.provider,
    parsed.data.apiKey
  );
  if (!testResult.ok) {
    return NextResponse.json(
      { error: testResult.message, errorType: testResult.errorType },
      { status: 400 }
    );
  }

  const encrypted = encryptSecret(parsed.data.apiKey);
  const keyHint = maskToken(parsed.data.apiKey);
  const nowIso = new Date().toISOString();

  // Preserve the other provider's default status unless user has no default or explicitly requested setDefault.
  const { data: existingRows } = await admin
    .from("user_ai_providers")
    .select("provider, is_default")
    .eq("user_id", user.id);

  const otherDefaultExists = (existingRows ?? []).some(
    (r) => r.provider !== parsed.data.provider && Boolean(r.is_default)
  );
  const thisWasDefault = (existingRows ?? []).some(
    (r) => r.provider === parsed.data.provider && Boolean(r.is_default)
  );
  const shouldBeDefault =
    parsed.data.setDefault === true || thisWasDefault || !otherDefaultExists;

  if (parsed.data.setDefault === true && otherDefaultExists) {
    await admin
      .from("user_ai_providers")
      .update({ is_default: false })
      .eq("user_id", user.id);
  }

  const { error: upsertError } = await admin
    .from("user_ai_providers")
    .upsert(
      {
        user_id: user.id,
        provider: parsed.data.provider,
        model_name: parsed.data.modelName ?? null,
        encrypted_api_key: encrypted,
        key_hint: keyHint,
        status: "connected",
        is_default: shouldBeDefault,
        last_tested_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      },
      { onConflict: "user_id,provider" }
    );

  if (upsertError) {
    return NextResponse.json(
      {
        error:
          "Could not save AI configuration. Ensure migration 0009_multi_ai_providers.sql has been applied in Supabase.",
      },
      { status: 500 }
    );
  }

  const { state } = await fetchUserSafeState(admin, user.id);
  return NextResponse.json({
    ok: true,
    providers: state,
  });
}

/**
 * DELETE /api/integrations/ai?provider=gemini|groq
 * Disconnects ONLY the specified provider and preserves the other provider's key.
 * If the disconnected provider was the default, promotes the remaining provider.
 */
export async function DELETE(req: NextRequest) {
  const providerParam = req.nextUrl.searchParams.get("provider")?.trim();
  const parsedProvider = providerEnum.safeParse(providerParam);
  if (!parsedProvider.success) {
    return NextResponse.json(
      { error: "Specify provider=gemini or provider=groq to disconnect." },
      { status: 400 }
    );
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      providers: { gemini: null, groq: null, defaultProvider: null },
    });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const target = parsedProvider.data;

  const { error } = await admin
    .from("user_ai_providers")
    .delete()
    .eq("user_id", user.id)
    .eq("provider", target);

  if (error) {
    return NextResponse.json(
      { error: "Could not disconnect AI provider." },
      { status: 500 }
    );
  }

  // If the other provider still exists and no default is set, promote it.
  const { data: remaining } = await admin
    .from("user_ai_providers")
    .select("provider, is_default")
    .eq("user_id", user.id);

  if (remaining && remaining.length > 0 && !remaining.some((r) => r.is_default)) {
    const first = remaining[0];
    if (first?.provider) {
      await admin
        .from("user_ai_providers")
        .update({ is_default: true })
        .eq("user_id", user.id)
        .eq("provider", first.provider);
    }
  }

  const { state } = await fetchUserSafeState(admin, user.id);
  return NextResponse.json({ ok: true, providers: state });
}
