import { NextRequest, NextResponse } from "next/server";
import { readDb } from "@/lib/data/store";
import { generateAchievementGuide } from "@/lib/ai/engine";
import { decryptSecret } from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { UserAiProviderConfig, UserAiProviderSlug } from "@/lib/ai/types";

export const maxDuration = 45;

function mapRowToGuide(row: Record<string, unknown>) {
  return {
    achievementId: row.achievement_id ? String(row.achievement_id) : undefined,
    gameId: row.game_id ? String(row.game_id) : undefined,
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
  req: NextRequest,
  context: { params: Promise<{ achievementId: string }> }
) {
  const { achievementId } = await context.params;
  const requestedGameId = req.nextUrl.searchParams.get("gameId")?.trim() || null;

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
  let query = admin
    .from("achievement_guides")
    .select("*")
    .eq("achievement_id", achievementId);

  if (requestedGameId) {
    query = query.eq("game_id", requestedGameId);
  }

  const { data: cached, error } = await query.maybeSingle();

  if (error || !cached) {
    return NextResponse.json({ cached: false, guide: null });
  }

  // Defensive identity check: never return a guide associated with a different achievement.
  if (String(cached.achievement_id) !== achievementId) {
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
  let requestedGameId: string | null = null;
  let requestedProvider: UserAiProviderSlug | null = null;
  try {
    const raw = await req.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as {
        force?: boolean;
        gameId?: string;
        provider?: string;
      };
      force = Boolean(parsed.force);
      requestedGameId =
        typeof parsed.gameId === "string" && parsed.gameId.trim()
          ? parsed.gameId.trim()
          : null;
      if (parsed.provider === "gemini" || parsed.provider === "groq") {
        requestedProvider = parsed.provider;
      }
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

    if (requestedGameId && String(achievement.game_id) !== requestedGameId) {
      return NextResponse.json(
        { error: "Achievement does not belong to the requested game." },
        { status: 409 }
      );
    }

    if (!force) {
      const { data: existing } = await admin
        .from("achievement_guides")
        .select("*")
        .eq("achievement_id", achievement.id)
        .eq("game_id", achievement.game_id)
        .maybeSingle();

      if (
        existing &&
        String(existing.achievement_id) === String(achievement.id) &&
        String(existing.game_id) === String(achievement.game_id) &&
        new Date(String(existing.expires_at)).getTime() > Date.now()
      ) {
        return NextResponse.json({
          cached: true,
          guide: mapRowToGuide(existing as Record<string, unknown>),
        });
      }
    }

    // Resolve the authenticated user's own encrypted AI provider configuration,
    // richer game metadata, and the player's current unlock status in parallel.
    const [aiRes, gameRes, uaRes] = await Promise.all([
      admin
        .from("user_ai_providers")
        .select("provider, model_name, encrypted_api_key, status, is_default")
        .eq("user_id", user.id),
      admin
        .from("games")
        .select("title, release_date, genres, developer")
        .eq("id", achievement.game_id)
        .maybeSingle(),
      admin
        .from("user_achievements")
        .select("unlocked")
        .eq("user_id", user.id)
        .eq("achievement_id", achievement.id)
        .maybeSingle(),
    ]);

    let userProvider: UserAiProviderConfig | null = null;
    const aiRows = (aiRes.data ?? []).filter(
      (r) => Boolean(r.encrypted_api_key) && r.status !== "disconnected"
    );
    const chosenRow =
      (requestedProvider
        ? aiRows.find((r) => r.provider === requestedProvider)
        : undefined) ??
      aiRows.find((r) => Boolean(r.is_default)) ??
      aiRows[0];

    let fallbackProvider: UserAiProviderConfig | null = null;
    if (chosenRow?.encrypted_api_key) {
      try {
        const decryptedKey = decryptSecret(String(chosenRow.encrypted_api_key));
        userProvider = {
          provider: chosenRow.provider as UserAiProviderSlug,
          apiKey: decryptedKey,
          modelName: chosenRow.model_name ? String(chosenRow.model_name) : null,
        };
      } catch {
        userProvider = null;
      }
    }

    const otherRow = aiRows.find((r) => r.provider !== chosenRow?.provider);
    if (otherRow?.encrypted_api_key) {
      try {
        const decryptedBackup = decryptSecret(String(otherRow.encrypted_api_key));
        fallbackProvider = {
          provider: otherRow.provider as UserAiProviderSlug,
          apiKey: decryptedBackup,
          modelName: otherRow.model_name ? String(otherRow.model_name) : null,
        };
      } catch {
        fallbackProvider = null;
      }
    }

    const game = gameRes.data;
    const gameGenres = Array.isArray(game?.genres)
      ? (game.genres as string[]).filter((g) => typeof g === "string")
      : [];

    const guide = await generateAchievementGuide({
      achievementId: String(achievement.id),
      gameId: String(achievement.game_id),
      gameTitle: game?.title ?? "Unknown game",
      gameReleaseDate: game?.release_date ? String(game.release_date) : null,
      gameGenres,
      gameDeveloper: game?.developer ? String(game.developer) : null,
      platformSlug: achievement.platform_slug as "psn" | "xbox",
      achievementTitle: achievement.title,
      achievementDescription: achievement.description,
      trophyTier: achievement.trophy_tier,
      gamerscore: achievement.gamerscore,
      isHidden: Boolean(achievement.is_hidden),
      isUnlocked:
        typeof uaRes.data?.unlocked === "boolean" ? uaRes.data.unlocked : null,
      forceRefresh: force,
      userProvider,
      fallbackProvider,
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
  if (requestedGameId && ach.gameId !== requestedGameId) {
    return NextResponse.json(
      { error: "Achievement does not belong to the requested game." },
      { status: 409 }
    );
  }
  const game = db.games.find((g) => g.id === ach.gameId);
  const guide = await generateAchievementGuide({
    achievementId: ach.id,
    gameId: ach.gameId,
    gameTitle: game?.title ?? "Unknown game",
    gameReleaseDate: game?.releaseDate ?? null,
    gameGenres: game?.genres ?? [],
    gameDeveloper: game?.developer ?? null,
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
