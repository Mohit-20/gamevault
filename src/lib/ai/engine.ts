import { z } from "zod";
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
  UserAiProviderConfig,
  UserAiProviderSlug,
} from "@/lib/ai/types";

const aiOutputSchema = z.object({
  status: z.enum(["available", "incomplete", "unavailable"]).default("incomplete"),
  summary: z.string().nullable().default(null),
  missionOrLocation: z.string().nullable().optional().default(null),
  steps: z.array(z.string()).max(14).default([]),
  prerequisites: z.array(z.string()).max(10).default([]),
  proTips: z.array(z.string()).max(8).optional().default([]),
  commonMistakes: z.array(z.string()).max(6).optional().default([]),
  stage: z
    .enum([
      "story",
      "missable",
      "collectible",
      "difficulty",
      "multiplayer",
      "post_game",
      "cleanup",
      "unknown",
    ])
    .default("unknown"),
  isMissable: z.boolean().nullable().default(null),
  postGameAvailable: z.boolean().nullable().optional().default(null),
  multiplePlaythroughsRequired: z.boolean().nullable().optional().default(null),
  difficultyRequirement: z.string().nullable().default(null),
  estimatedDifficulty: z.string().nullable().optional().default(null),
  containsSpoilers: z.boolean().default(false),
  confidence: z.enum(["high", "medium", "low"]).default("low"),
  verifiedFacts: z.array(z.string()).max(10).default([]),
  aiInferences: z.array(z.string()).max(10).default([]),
});

const PROVIDERS: Record<UserAiProviderSlug, AiGuideProvider> = {
  gemini: geminiProvider,
  groq: groqProvider,
};

const CACHE_TTL_DAYS = 14;
export const NO_LIVE_PAGE_MESSAGE =
  "No webpage content could be retrieved. Guide generated using available information only.";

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
 * Extracts a JSON object cleanly whether the model returned bare JSON,
 * markdown-fenced JSON, or JSON wrapped in brief prose (common with search grounding).
 */
function parseModelJson(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch?.[1]?.trim() ?? trimmed;

  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as unknown;
    }
    throw new Error("AI response did not contain valid JSON.");
  }
}

function normalizeForCompare(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function buildGuidePrompt(input: GuideGenerationInput): string {
  const kindLabel =
    input.platformSlug === "psn" ? "PlayStation Trophy" : "Xbox Achievement";
  const valueLabel =
    input.platformSlug === "psn"
      ? input.trophyTier
        ? `Tier: ${input.trophyTier}`
        : "Tier: unknown"
      : input.gamerscore !== null
      ? `Gamerscore: ${input.gamerscore}G`
      : "Gamerscore: unknown";

  const gameContextLines = [
    `Game Title: ${input.gameTitle}`,
    input.gameId ? `Game ID: ${input.gameId}` : null,
    input.gameDeveloper ? `Developer: ${input.gameDeveloper}` : null,
    input.gameReleaseDate ? `Release Date: ${input.gameReleaseDate}` : null,
    input.gameGenres && input.gameGenres.length > 0
      ? `Genres: ${input.gameGenres.join(", ")}`
      : null,
  ].filter(Boolean) as string[];

  const achContextLines = [
    `Platform: ${kindLabel}`,
    input.achievementId ? `Achievement/Trophy ID: ${input.achievementId}` : null,
    `Exact Achievement Title: "${input.achievementTitle}"`,
    `Official Description: ${input.achievementDescription ?? "Not provided (possibly hidden or unavailable)"}`,
    valueLabel,
    `Hidden in Platform UI: ${input.isHidden ? "yes" : "no"}`,
    typeof input.isUnlocked === "boolean"
      ? `Player Current Status: ${input.isUnlocked ? "Already unlocked" : "Locked"}`
      : null,
  ].filter(Boolean) as string[];

  const hasRetrievedContent = input.sourceNotes.length > 0;
  const researchBlock = hasRetrievedContent
    ? [
        "=== RETRIEVED WEBPAGE CONTENT (USE AS PRIMARY EVIDENCE) ===",
        ...input.sourceNotes,
        "",
      ]
    : [
        "=== RETRIEVED WEBPAGE CONTENT ===",
        "No webpage content could be retrieved for this achievement.",
        "Be strictly conservative: do NOT invent mission names, NPCs, locations, or unlock requirements.",
        'If you cannot provide reliable unlock steps, set status to "incomplete" and confidence to "low".',
        "",
      ];

  return [
    `You are an experienced trophy/achievement guide author writing a verified, actionable walkthrough for ONE specific ${kindLabel}.`,
    "",
    "=== EXACT TARGET (DO NOT MIX WITH ANY OTHER ACHIEVEMENT) ===",
    ...gameContextLines,
    ...achContextLines,
    "",
    ...researchBlock,
    "=== WALKTHROUGH QUALITY RULES ===",
    `- CRITICAL: Do NOT simply repeat or paraphrase the official description ("${input.achievementDescription ?? input.achievementTitle}"). Explain HOW to unlock it, not just WHAT it requires.`,
    "- Prioritize facts present in the RETRIEVED WEBPAGE CONTENT above. Every detail must match THIS exact achievement title and game. Never confuse it with a neighboring or differently named mission/trophy.",
    "- Include where supported: exact mission/activity/location, prerequisites before attempting, concrete numbered step-by-step instructions, specific objectives/actions/NPCs/items/collectibles, recommended strategy/pro tips, difficulty or timing considerations, and common mistakes that prevent unlocking.",
    "- State whether it is missable, whether it can be completed after finishing the main story (postGameAvailable), and whether multiple playthroughs are required — use null whenever unsure instead of guessing.",
    "- Never copy copyrighted walkthrough text verbatim; synthesize concise, original, practical instructions.",
    "- Separate verifiedFacts (directly confirmed from official metadata or retrieved webpage content) from aiInferences (helpful strategy, loadouts, or general advice).",
    "- Set containsSpoilers=true if the walkthrough mentions late-game story events, character fates, endings, or hidden twists.",
    "- Keep sections clean and omit irrelevant filler (use [] or null when not applicable).",
    "",
    "=== OUTPUT FORMAT ===",
    "Return ONLY a single valid JSON object (no commentary before or after) matching this exact structure:",
    `{
  "status": "available" | "incomplete" | "unavailable",
  "summary": string | null,
  "missionOrLocation": string | null,
  "steps": string[],
  "prerequisites": string[],
  "proTips": string[],
  "commonMistakes": string[],
  "stage": "story" | "missable" | "collectible" | "difficulty" | "multiplayer" | "post_game" | "cleanup" | "unknown",
  "isMissable": boolean | null,
  "postGameAvailable": boolean | null,
  "multiplePlaythroughsRequired": boolean | null,
  "difficultyRequirement": string | null,
  "estimatedDifficulty": string | null,
  "containsSpoilers": boolean,
  "confidence": "high" | "medium" | "low",
  "verifiedFacts": string[],
  "aiInferences": string[]
}`,
  ].join("\n");
}

function buildExpiresAt(now: Date): string {
  return new Date(now.getTime() + CACHE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

function mergeStructuredNotes(parsed: z.infer<typeof aiOutputSchema>) {
  const verifiedFacts = [...parsed.verifiedFacts];
  const aiInferences = [...parsed.aiInferences];

  if (parsed.missionOrLocation?.trim()) {
    const line = `Location / Mission: ${parsed.missionOrLocation.trim()}`;
    if (!verifiedFacts.some((f) => f.toLowerCase().startsWith("location / mission:"))) {
      verifiedFacts.unshift(line);
    }
  }
  if (parsed.postGameAvailable === true) {
    const line = "Post-game: Can be completed after the main story.";
    if (!verifiedFacts.some((f) => f.toLowerCase().startsWith("post-game:"))) {
      verifiedFacts.push(line);
    }
  } else if (parsed.postGameAvailable === false) {
    const line = "Post-game: Cannot be completed after the main story (complete before the point of no return).";
    if (!verifiedFacts.some((f) => f.toLowerCase().startsWith("post-game:"))) {
      verifiedFacts.push(line);
    }
  }
  if (parsed.multiplePlaythroughsRequired === true) {
    const line = "Playthroughs: Multiple playthroughs required.";
    if (!verifiedFacts.some((f) => f.toLowerCase().startsWith("playthroughs:"))) {
      verifiedFacts.push(line);
    }
  } else if (parsed.multiplePlaythroughsRequired === false) {
    const line = "Playthroughs: Unlockable in a single playthrough.";
    if (!verifiedFacts.some((f) => f.toLowerCase().startsWith("playthroughs:"))) {
      verifiedFacts.push(line);
    }
  }

  for (const tip of parsed.proTips ?? []) {
    const clean = tip.trim();
    if (!clean) continue;
    const tagged = clean.toLowerCase().startsWith("pro tip:") ? clean : `Pro tip: ${clean}`;
    if (!aiInferences.includes(tagged)) {
      aiInferences.push(tagged);
    }
  }

  for (const mistake of parsed.commonMistakes ?? []) {
    const clean = mistake.trim();
    if (!clean) continue;
    const tagged = clean.toLowerCase().startsWith("common mistake:")
      ? clean
      : `Common mistake: ${clean}`;
    if (!aiInferences.includes(tagged)) {
      aiInferences.push(tagged);
    }
  }

  return { verifiedFacts, aiInferences };
}

function mergeSources(
  liveStatuses: GuideSource[],
  groundedSources: GuideSource[],
  fallbackSearchSources: GuideSource[]
): GuideSource[] {
  const seen = new Set<string>();
  const combined: GuideSource[] = [];

  for (const s of liveStatuses) {
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    combined.push(s);
  }
  for (const s of groundedSources) {
    if (seen.has(s.url)) continue;
    seen.add(s.url);
    combined.push({
      ...s,
      retrievalStatus: s.retrievalStatus ?? "verified",
      sourceKind: "grounded",
    });
  }
  // Include search reference links only when we have room or no extracted pages.
  const hasExtracted = combined.some(
    (s) => s.retrievalStatus === "extracted" || s.retrievalStatus === "verified"
  );
  if (!hasExtracted) {
    for (const s of fallbackSearchSources) {
      if (seen.has(s.url)) continue;
      seen.add(s.url);
      combined.push({
        ...s,
        retrievalStatus: "discovered",
        sourceKind: "search",
      });
    }
  }
  return combined.slice(0, 8);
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
      verifiedFacts: params.achievementDescription
        ? [`Official description: ${params.achievementDescription}`]
        : [],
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
    // Step 1: Discover and actually FETCH + EXTRACT readable webpage content server-side
    // BEFORE asking the AI model to write the walkthrough.
    const research = await runLiveWalkthroughResearch({
      gameId: params.gameId ?? "unknown-game",
      achievementId: params.achievementId ?? "unknown-achievement",
      gameTitle: params.gameTitle,
      achievementTitle: params.achievementTitle,
      platformSlug: params.platformSlug,
      force: params.forceRefresh,
    });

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

    // Step 2: Generate the walkthrough using the user's configured provider.
    // Gemini ALWAYS uses native Google Search grounding so real Google search results
    // and citations are available even when third-party sites block datacenter fetches.
    // Groq relies on the separate live webpage retrieval pipeline above.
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

    const rawJson = parseModelJson(text);
    const parsed = aiOutputSchema.parse(rawJson);

    // Promote extracted sources to "verified" once actually fed into the successful generation.
    const finalizedLiveStatuses: GuideSource[] = research.sourceStatuses.map((s) =>
      s.retrievalStatus === "extracted" ? { ...s, retrievalStatus: "verified" } : s
    );

    const finalSources = mergeSources(
      finalizedLiveStatuses,
      groundedSources,
      fallbackSearchSources
    );

    const hasReadableEvidence =
      groundedSources.length > 0 ||
      groundedSnippets.length > 0 ||
      finalSources.some(
        (s) => s.retrievalStatus === "extracted" || s.retrievalStatus === "verified"
      );

    // Guard against low-value responses that only parrot the official description.
    const officialNorm = params.achievementDescription
      ? normalizeForCompare(params.achievementDescription)
      : "";
    const summaryNorm = parsed.summary ? normalizeForCompare(parsed.summary) : "";
    const isParroted =
      parsed.steps.length === 0 &&
      Boolean(officialNorm) &&
      summaryNorm === officialNorm;

    const effectiveStatus = isParroted ? "incomplete" : parsed.status;
    const confidence = computeVerifiedConfidence(
      parsed.confidence,
      groundedSources.length > 0
        ? [
            ...groundedSources,
            ...finalSources.filter((s) => !groundedSources.some((g) => g.url === s.url)),
          ]
        : finalSources,
      effectiveStatus
    );

    const { verifiedFacts, aiInferences } = mergeStructuredNotes(parsed);
    if (groundedSnippets.length > 0) {
      for (const snip of groundedSnippets.slice(0, 3)) {
        if (!verifiedFacts.includes(snip)) {
          verifiedFacts.push(snip);
        }
      }
    }
    const difficultyLabel =
      parsed.difficultyRequirement?.trim() ||
      parsed.estimatedDifficulty?.trim() ||
      null;

    return {
      achievementId: params.achievementId,
      gameId: params.gameId,
      provider: provider.name,
      modelName,
      status: effectiveStatus,
      summary: parsed.summary,
      steps: parsed.steps,
      prerequisites: parsed.prerequisites,
      stage: parsed.stage,
      isMissable: parsed.isMissable,
      difficultyRequirement: difficultyLabel,
      containsSpoilers: parsed.containsSpoilers,
      confidence,
      verifiedFacts,
      aiInferences,
      sources: finalSources,
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      missionOrLocation: parsed.missionOrLocation,
      proTips: parsed.proTips,
      commonMistakes: parsed.commonMistakes,
      postGameAvailable: parsed.postGameAvailable,
      multiplePlaythroughsRequired: parsed.multiplePlaythroughsRequired,
      estimatedDifficulty: parsed.estimatedDifficulty,
      researchNote: hasReadableEvidence ? null : NO_LIVE_PAGE_MESSAGE,
      groundedUsed:
        groundedSources.length > 0 || groundedSnippets.length > 0,
    };
  } catch (error) {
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
      verifiedFacts: params.achievementDescription
        ? [`Official description: ${params.achievementDescription}`]
        : [],
      aiInferences: [],
      sources: fallbackSearchSources.map((s) => ({
        ...s,
        retrievalStatus: "discovered",
      })),
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      errorMessage: msg,
      researchNote: NO_LIVE_PAGE_MESSAGE,
    };
  }
}
