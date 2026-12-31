import { geminiProvider } from "@/lib/ai/providers/gemini";
import { groqProvider } from "@/lib/ai/providers/groq";
import {
  buildReferenceSources,
  computeVerifiedConfidence,
} from "@/lib/ai/research";
import { runLiveWalkthroughResearch } from "@/lib/ai/web-research";
import type {
  AiGuideProvider,
  AiGuideResult,
  ConnectionTestResult,
  GuideGenerationInput,
  GuideSource,
  GuideStage,
  UserAiProviderConfig,
  UserAiProviderSlug,
} from "@/lib/ai/types";

const PROVIDERS: Record<UserAiProviderSlug, AiGuideProvider> = {
  gemini: geminiProvider,
  groq: groqProvider,
};

const CACHE_TTL_DAYS = 14;

export function getAiProvider(slug: UserAiProviderSlug): AiGuideProvider {
  return PROVIDERS[slug];
}

export async function testAiProviderConnection(
  providerSlug: UserAiProviderSlug,
  apiKey: string
): Promise<ConnectionTestResult> {
  const provider = PROVIDERS[providerSlug];
  return provider.testConnection(apiKey);
}

/**
 * Natural-language walkthrough prompt designed to match the depth, clarity,
 * and helpfulness of asking the official Gemini app directly.
 */
export function buildGuidePrompt(input: GuideGenerationInput): string {
  const kindLabel =
    input.platformSlug === "psn" ? "trophy" : "achievement";
  const valueLabel =
    input.platformSlug === "psn"
      ? input.trophyTier
        ? `Tier: ${input.trophyTier}`
        : null
      : input.gamerscore !== null
      ? `Gamerscore: ${input.gamerscore}G`
      : null;

  const contextLines = [
    `Game: ${input.gameTitle}`,
    input.gameDeveloper ? `Developer: ${input.gameDeveloper}` : null,
    input.gameReleaseDate ? `Release Date: ${input.gameReleaseDate}` : null,
    input.gameGenres && input.gameGenres.length > 0
      ? `Genres: ${input.gameGenres.join(", ")}`
      : null,
    `Platform: ${input.platformSlug === "psn" ? "PlayStation" : "Xbox"}`,
    `Exact ${kindLabel} title: "${input.achievementTitle}"`,
    input.achievementDescription
      ? `Official description: ${input.achievementDescription}`
      : "Official description: Not provided (possibly hidden or unavailable)",
    valueLabel,
    input.isHidden ? "Hidden in platform UI: yes" : null,
    typeof input.isUnlocked === "boolean"
      ? `Player status: ${input.isUnlocked ? "Already unlocked" : "Locked"}`
      : null,
  ].filter(Boolean) as string[];

  const hasRetrievedContent = input.sourceNotes.length > 0;
  const researchBlock = hasRetrievedContent
    ? [
        "Retrieved webpage excerpts (prioritize these facts):",
        ...input.sourceNotes,
        "",
      ]
    : [];

  return [
    `How do I unlock the "${input.achievementTitle}" ${kindLabel} in ${input.gameTitle}?`,
    "",
    "Context:",
    ...contextLines,
    "",
    ...researchBlock,
    "Please write a comprehensive, natural, easy-to-follow walkthrough — just like a helpful response from an experienced gamer in a conversational AI assistant. Do NOT return JSON; write clean Markdown with clear headings and concise bullet points/numbered steps.",
    "",
    "Structure your guide like a real, thorough gaming walkthrough using these Markdown headings (omit a section only if completely irrelevant):",
    "## Overview",
    "Briefly explain what actually triggers the unlock and when the trophy becomes available (do not simply repeat the official description).",
    "## Prerequisites & Exact Objectives",
    "List required quests, story progress, items, NPCs, bosses, or locations.",
    "## Step-by-Step Walkthrough",
    "Provide clear, numbered, actionable instructions explaining HOW to unlock it.",
    "## Locations, Bosses, NPCs & Items",
    "Summarize the key people, places, enemies, or collectibles involved.",
    "## Strategy, Tips & Missable Conditions",
    "Share practical combat/approach tips, common mistakes to avoid, whether it is missable, and whether it can be earned post-game or requires another playthrough.",
    "",
    "Accuracy rules:",
    "- Focus strictly on this exact game and achievement title. Never mix it up with another trophy or mission.",
    "- Prioritize facts from official guides, PSNProfiles, TrueTrophies, TrueAchievements, PowerPyx, IGN, or established walkthrough sites.",
    "- Do NOT invent bosses, mission names, NPCs, locations, or unlock rules. If specific details are unavailable or unconfirmed, say so plainly while still giving whatever helpful guidance is known.",
    "- If mentioning major late-game story spoilers, add a short spoiler note at the top.",
  ].join("\n");
}

function buildExpiresAt(now: Date): string {
  return new Date(now.getTime() + CACHE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function inferStageFromText(text: string): {
  stage: GuideStage;
  isMissable: boolean | null;
  containsSpoilers: boolean;
} {
  const lower = text.toLowerCase();
  const containsSpoilers = /spoiler warning|major spoiler|story spoiler/i.test(text);
  const explicitlyMissable =
    /\bis missable\b|\bcan be missed\b|\bpoint of no return\b|\bpermanently missable\b/.test(
      lower
    ) && !/\bnot missable\b|\bisn't missable\b|\bno missable\b/.test(lower);

  if (explicitlyMissable) {
    return { stage: "missable", isMissable: true, containsSpoilers };
  }
  if (/\bpost-game\b|\bafter completing the main story\b|\bafter the story\b/.test(lower)) {
    return { stage: "post_game", isMissable: false, containsSpoilers };
  }
  if (/\bcollectible\b|\bfind all\b|\blocate all\b/.test(lower)) {
    return { stage: "collectible", isMissable: null, containsSpoilers };
  }
  if (/\bmultiplayer\b|\bco-op\b|\bonline match\b/.test(lower)) {
    return { stage: "multiplayer", isMissable: null, containsSpoilers };
  }
  return { stage: "unknown", isMissable: null, containsSpoilers };
}

function mergeSources(
  liveStatuses: GuideSource[],
  groundedSources: GuideSource[],
  fallbackSearchSources: GuideSource[]
): GuideSource[] {
  const seen = new Set<string>();
  const combined: GuideSource[] = [];

  for (const s of groundedSources) {
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    combined.push({
      ...s,
      retrievalStatus: "verified",
      sourceKind: "grounded",
    });
  }
  for (const s of liveStatuses) {
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    combined.push(s);
  }

  // Keep only genuinely grounded/verified/extracted sources in normal user-facing guides.
  void fallbackSearchSources;
  return combined
    .filter(
      (s) => s.retrievalStatus === "extracted" || s.retrievalStatus === "verified"
    )
    .slice(0, 6);
}

export async function generateAchievementGuide(params: {
  achievementId?: string;
  gameId?: string;
  gameTitle: string;
  gameReleaseDate?: string | null;
  gameGenres?: string[];
  gameDeveloper?: string | null;
  platformSlug: "psn" | "xbox";
  achievementTitle: string;
  achievementDescription: string | null;
  trophyTier: "bronze" | "silver" | "gold" | "platinum" | null;
  gamerscore: number | null;
  isHidden: boolean;
  isUnlocked?: boolean | null;
  forceRefresh?: boolean;
  userProvider: UserAiProviderConfig | null;
  fallbackProvider?: UserAiProviderConfig | null;
}): Promise<AiGuideResult> {
  const now = new Date();
  const fallbackSearchSources = buildReferenceSources({
    gameTitle: params.gameTitle,
    achievementTitle: params.achievementTitle,
    platformSlug: params.platformSlug,
  });

  if (!params.userProvider || !params.userProvider.apiKey.trim()) {
    return {
      achievementId: params.achievementId,
      gameId: params.gameId,
      provider: "unavailable",
      modelName: null,
      status: "unavailable",
      summary:
        "Configure your personal Google Gemini or Groq API key in Settings → AI Gaming Guide to generate unlock guides.",
      steps: [],
      prerequisites: [],
      stage: "unknown",
      isMissable: null,
      difficultyRequirement: null,
      containsSpoilers: false,
      confidence: "low",
      verifiedFacts: [],
      aiInferences: [],
      sources: fallbackSearchSources.map((s) => ({
        ...s,
        retrievalStatus: "discovered",
      })),
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      errorMessage: "No AI provider configured for this account.",
    };
  }

  const provider = PROVIDERS[params.userProvider.provider];

  try {
    // Attempt non-blocking research retrieval when available, but NEVER block
    // or weaken guide generation if third-party sites are inaccessible.
    let research = {
      extractedDocuments: [] as Awaited<ReturnType<typeof runLiveWalkthroughResearch>>["extractedDocuments"],
      sourceStatuses: [] as Awaited<ReturnType<typeof runLiveWalkthroughResearch>>["sourceStatuses"],
      extractedCount: 0,
    };
    // Only run external DuckDuckGo scraping for Groq (which has no native search).
    // Gemini uses native Google Search grounding directly inside its API call,
    // avoiding wasted 16s latency that causes Vercel serverless timeouts.
    if (provider.name !== "gemini") {
      try {
        research = await runLiveWalkthroughResearch({
          gameId: params.gameId ?? "unknown-game",
          achievementId: params.achievementId ?? "unknown-achievement",
          gameTitle: params.gameTitle,
          achievementTitle: params.achievementTitle,
          platformSlug: params.platformSlug,
          force: params.forceRefresh,
        });
      } catch {
        // Proceed immediately using Groq's available knowledge.
      }
    }

    const sourceNotes = research.extractedDocuments.map(
      (doc, idx) =>
        `[Source ${idx + 1}: ${doc.domain} — ${doc.title}]\nURL: ${doc.url}\n${doc.excerpt}`
    );

    const prompt = buildGuidePrompt({
      achievementId: params.achievementId,
      gameId: params.gameId,
      gameTitle: params.gameTitle,
      gameReleaseDate: params.gameReleaseDate,
      gameGenres: params.gameGenres,
      gameDeveloper: params.gameDeveloper,
      platformSlug: params.platformSlug,
      achievementTitle: params.achievementTitle,
      achievementDescription: params.achievementDescription,
      trophyTier: params.trophyTier,
      gamerscore: params.gamerscore,
      isHidden: params.isHidden,
      isUnlocked: params.isUnlocked,
      sources: research.sourceStatuses,
      sourceNotes,
    });

    const useGeminiGrounding = provider.name === "gemini";

    const {
      text,
      modelName,
      groundedSources = [],
      groundedSnippets = [],
    } = await provider.generate(
      prompt,
      {
        apiKey: params.userProvider.apiKey,
        modelName: params.userProvider.modelName,
      },
      { useSearchGrounding: useGeminiGrounding }
    );

    const cleanedText = text.trim();
    const finalizedLiveStatuses: GuideSource[] = research.sourceStatuses.map((s) =>
      s.retrievalStatus === "extracted" ? { ...s, retrievalStatus: "verified" } : s
    );

    const finalSources = mergeSources(
      finalizedLiveStatuses,
      groundedSources,
      fallbackSearchSources
    );

    const { stage, isMissable, containsSpoilers } = inferStageFromText(cleanedText);

    // Keep DB field valid without showing confidence in UI.
    const internalConfidence = computeVerifiedConfidence(
      "medium",
      groundedSources.length > 0
        ? [
            ...groundedSources,
            ...finalSources.filter((s) => !groundedSources.some((g) => g.url === s.url)),
          ]
        : finalSources,
      "available"
    );

    return {
      achievementId: params.achievementId,
      gameId: params.gameId,
      provider: provider.name,
      modelName,
      status: "available",
      summary: cleanedText,
      steps: [],
      prerequisites: [],
      stage,
      isMissable,
      difficultyRequirement: null,
      containsSpoilers,
      confidence: internalConfidence,
      verifiedFacts: [],
      aiInferences: [],
      sources: finalSources,
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      researchNote: null,
      groundedUsed:
        groundedSources.length > 0 || groundedSnippets.length > 0,
    };
  } catch (error) {
    // Automatic secondary-provider failover: if the user configured BOTH Gemini
    // and Groq and the primary hits 429/503/timeout, seamlessly try the backup.
    if (
      params.fallbackProvider &&
      params.fallbackProvider.apiKey.trim() &&
      params.fallbackProvider.provider !== params.userProvider.provider
    ) {
      try {
        return await generateAchievementGuide({
          ...params,
          userProvider: params.fallbackProvider,
          fallbackProvider: null,
        });
      } catch {
        // Fall through to report the primary error cleanly.
      }
    }

    const msg = error instanceof Error ? error.message : "AI guide generation failed.";
    return {
      achievementId: params.achievementId,
      gameId: params.gameId,
      provider: provider.name,
      modelName: null,
      status: "unavailable",
      summary: null,
      steps: [],
      prerequisites: [],
      stage: "unknown",
      isMissable: null,
      difficultyRequirement: null,
      containsSpoilers: false,
      confidence: "low",
      verifiedFacts: [],
      aiInferences: [],
      sources: [],
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      errorMessage: msg,
      researchNote: null,
    };
  }
}
