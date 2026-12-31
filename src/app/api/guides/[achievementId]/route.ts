import { NextRequest, NextResponse } from "next/server";
import { readDb } from "@/lib/data/store";
import { generateAchievementGuide } from "@/lib/ai/engine";
import { decryptSecret } from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { UserAiProviderConfig, UserAiProviderSlug } from "@/lib/ai/types";

export const maxDuration = 30;

function mapRowToGuide(row: Record<string, unknown>) {
  return {
    provider: row.provider,
    modelName: row.model_name,
    status: row.status,
    summary: row.summary,
    steps: Array.isArray(row.steps) ? row.steps : [],
    prerequisites: Array.isArray(row.prerequisites) ? row.prerequisites : [],
    stage: row.stage ?? "unknown",
    isMissable: typeof row.is_missable === "boolean" ? row.is_missable : null,
    difficultyRequirement: row.difficulty_requirement ?? null,
    containsSpoilers: Boolean(row.contains_spoilers),
    confidence: row.confidence ?? "low",
    verifiedFacts: Array.isArray(row.verified_facts) ? row.verified_facts : [],
    aiInferences: Array.isArray(row.ai_inferences) ? row.ai_inferences : [],
    sources: Array.isArray(row.sources) ? row.sources : [],
    retrievedAt: row.retrieved_at,
    expiresAt: row.expires_at,
  };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ achievementId: string }> }
) {
  const { achievementId } = await context.params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ cached: false, guide: null });
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const { data: cached, error } = await admin
    .from("achievement_guides")
    .select("*")
    .eq("achievement_id", achievementId)
    .maybeSingle();

  if (error || !cached) {
    return NextResponse.json({ cached: false, guide: null });
  }

  const isFresh = new Date(String(cached.expires_at)).getTime() > Date.now();
  return NextResponse.json({
    cached: true,
    fresh: isFresh,
    guide: mapRowToGuide(cached as Record<string, unknown>),
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ achievementId: string }> }
) {
  const { achievementId } = await context.params;
  let force = false;
  try {
    const raw = await req.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { force?: boolean };
      force = Boolean(parsed.force);
    }
  } catch {
    force = false;
  }

  const supabase = await createSupabaseServerClient();

  if (supabase) {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const limit = checkRateLimit(`ai-guide:${user.id}`, 12, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Too many guide requests. Please wait a minute and try again." },
        { status: 429 }
      );
    }

    const admin = createSupabaseAdminClient();

    if (!force) {
      const { data: existing } = await admin
        .from("achievement_guides")
        .select("*")
        .eq("achievement_id", achievementId)
        .maybeSingle();

      if (
        existing &&
        new Date(String(existing.expires_at)).getTime() > Date.now()
      ) {
        return NextResponse.json({
          cached: true,
          guide: mapRowToGuide(existing as Record<string, unknown>),
        });
      }
    }

    const { data: achievement, error: achError } = await admin
      .from("achievements")
      .select(
        "id, game_id, platform_slug, title, description, trophy_tier, gamerscore, is_hidden"
      )
      .eq("id", achievementId)
      .maybeSingle();

    if (achError || !achievement) {
      return NextResponse.json({ error: "Achievement not found." }, { status: 404 });
    }

    // Resolve the authenticated user's own encrypted AI provider configuration.
    let userProvider: UserAiProviderConfig | null = null;
    const { data: aiRow } = await admin
      .from("user_ai_providers")
      .select("provider, model_name, encrypted_api_key, status")
      .eq("user_id", user.id)
      .maybeSingle();

    if (aiRow?.encrypted_api_key && aiRow.status !== "disconnected") {
      try {
        const decryptedKey = decryptSecret(String(aiRow.encrypted_api_key));
        userProvider = {
          provider: aiRow.provider as UserAiProviderSlug,
          apiKey: decryptedKey,
          modelName: aiRow.model_name ? String(aiRow.model_name) : null,
        };
      } catch {
        userProvider = null;
      }
    }

    const { data: game } = await admin
      .from("games")
      .select("title")
      .eq("id", achievement.game_id)
      .maybeSingle();

    const guide = await generateAchievementGuide({
      gameTitle: game?.title ?? "Unknown game",
      platformSlug: achievement.platform_slug as "psn" | "xbox",
      achievementTitle: achievement.title,
      achievementDescription: achievement.description,
      trophyTier: achievement.trophy_tier,
      gamerscore: achievement.gamerscore,
      isHidden: Boolean(achievement.is_hidden),
      userProvider,
    });

    // Persist cache only when a real provider responded; never touch user_achievements.
    if (guide.provider !== "unavailable" && guide.status !== "unavailable") {
      await admin.from("achievement_guides").upsert(
        {
          achievement_id: achievement.id,
          game_id: achievement.game_id,
          platform_slug: achievement.platform_slug,
          provider: guide.provider,
          model_name: guide.modelName,
          status: guide.status,
          summary: guide.summary,
          steps: guide.steps,
          prerequisites: guide.prerequisites,
          stage: guide.stage,
          is_missable: guide.isMissable,
          difficulty_requirement: guide.difficultyRequirement,
          contains_spoilers: guide.containsSpoilers,
          confidence: guide.confidence,
          verified_facts: guide.verifiedFacts,
          ai_inferences: guide.aiInferences,
          sources: guide.sources,
          retrieved_at: guide.retrievedAt,
          expires_at: guide.expiresAt,
        },
        { onConflict: "achievement_id" }
      );
    }

    return NextResponse.json({ cached: false, guide });
  }

  // Local demo mode fallback: prompt user to sign in and configure in Settings.
  const db = readDb();
  const ach = db.achievements.find((a) => a.id === achievementId);
  if (!ach) {
    return NextResponse.json({ error: "Achievement not found." }, { status: 404 });
  }
  const game = db.games.find((g) => g.id === ach.gameId);
  const guide = await generateAchievementGuide({
    gameTitle: game?.title ?? "Unknown game",
    platformSlug: ach.platformSlug,
    achievementTitle: ach.title,
    achievementDescription: ach.description,
    trophyTier: ach.trophyTier,
    gamerscore: ach.gamerscore,
    isHidden: ach.isHidden,
    userProvider: null,
  });

  return NextResponse.json({ cached: false, guide });
}
