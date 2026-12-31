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
import type { UserAiProviderSafe, UserAiProviderSlug } from "@/lib/ai/types";

const aiActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test"),
    provider: z.enum(["gemini", "groq"]),
    apiKey: z.string().trim().min(1).optional(),
  }),
  z.object({
    action: z.literal("save"),
    provider: z.enum(["gemini", "groq"]),
    apiKey: z.string().trim().min(8, "API key looks too short.").max(512),
    modelName: z.string().trim().max(100).nullable().optional(),
  }),
]);

function mapSafeRow(row: Record<string, unknown>): UserAiProviderSafe {
  return {
    provider: row.provider as UserAiProviderSlug,
    modelName: row.model_name ? String(row.model_name) : null,
    keyHint: String(row.key_hint ?? "••••••••"),
    status: (row.status as UserAiProviderSafe["status"]) ?? "connected",
    lastTestedAt: row.last_tested_at ? String(row.last_tested_at) : null,
    lastError: row.last_error ? String(row.last_error) : null,
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

/**
 * GET /api/integrations/ai
 * Returns the authenticated user's safe AI configuration metadata.
 * NEVER returns the raw or encrypted API key.
 */
export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({
      config: null,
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
  const { data, error } = await admin
    .from("user_ai_providers_safe")
    .select(
      "provider, model_name, key_hint, status, last_tested_at, last_error, updated_at"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({
      config: null,
      encryptionReady: hasEncryptionKey(),
      migrationPending: true,
    });
  }

  return NextResponse.json({
    config: data ? mapSafeRow(data as Record<string, unknown>) : null,
    encryptionReady: hasEncryptionKey(),
    mode: "supabase",
  });
}

/**
 * POST /api/integrations/ai
 * - action="test": verifies connectivity with the entered (or saved) key.
 * - action="save": encrypts the API key with AES-256-GCM and persists it in Supabase.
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

  const rate = checkRateLimit(`ai-config:${user.id}`, 15, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait a minute and try again." },
      { status: 429 }
    );
  }

  const admin = createSupabaseAdminClient();

  if (parsed.data.action === "test") {
    let keyToTest = parsed.data.apiKey?.trim() ?? "";

    // If user didn't type a new key, test their currently saved encrypted key.
    if (!keyToTest) {
      const { data: saved } = await admin
        .from("user_ai_providers")
        .select("encrypted_api_key, provider")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!saved?.encrypted_api_key) {
        return NextResponse.json(
          { error: "Enter an API key to test the connection." },
          { status: 400 }
        );
      }

      if (saved.provider !== parsed.data.provider) {
        return NextResponse.json(
          { error: "Enter an API key for the newly selected provider to test it." },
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

    // Update last_tested_at/status only when testing the already-saved provider key.
    if (!parsed.data.apiKey) {
      await admin
        .from("user_ai_providers")
        .update({
          status: result.ok ? "connected" : "error",
          last_tested_at: nowIso,
          last_error: result.ok ? null : result.message,
        })
        .eq("user_id", user.id);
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

  // Verify the key works before persisting.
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

  const { data: saved, error: upsertError } = await admin
    .from("user_ai_providers")
    .upsert(
      {
        user_id: user.id,
        provider: parsed.data.provider,
        model_name: parsed.data.modelName ?? null,
        encrypted_api_key: encrypted,
        key_hint: keyHint,
        status: "connected",
        last_tested_at: nowIso,
        last_error: null,
        updated_at: nowIso,
      },
      { onConflict: "user_id" }
    )
    .select(
      "provider, model_name, key_hint, status, last_tested_at, last_error, updated_at"
    )
    .single();

  if (upsertError || !saved) {
    return NextResponse.json(
      {
        error:
          "Could not save AI configuration. Ensure migration 0008_user_ai_providers.sql has been applied in Supabase.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    config: mapSafeRow(saved as Record<string, unknown>),
  });
}

/**
 * DELETE /api/integrations/ai
 * Disconnects the user's configured AI provider and deletes the encrypted key.
 */
export async function DELETE() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: true });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("user_ai_providers")
    .delete()
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json(
      { error: "Could not disconnect AI provider." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
