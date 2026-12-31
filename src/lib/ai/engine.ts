import { z } from "zod";
import { geminiProvider } from "@/lib/ai/providers/gemini";
import { groqProvider } from "@/lib/ai/providers/groq";
import { buildReferenceSources } from "@/lib/ai/research";
import type {
  AiGuideProvider,
  AiGuideResult,
  GuideGenerationInput,
} from "@/lib/ai/types";

const aiOutputSchema = z.object({
  status: z.enum(["available", "incomplete", "unavailable"]).default("incomplete"),
  summary: z.string().nullable().default(null),
  steps: z.array(z.string()).max(12).default([]),
  prerequisites: z.array(z.string()).max(8).default([]),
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
  difficultyRequirement: z.string().nullable().default(null),
  containsSpoilers: z.boolean().default(false),
  confidence: z.enum(["high", "medium", "low"]).default("low"),
  verifiedFacts: z.array(z.string()).max(8).default([]),
  aiInferences: z.array(z.string()).max(8).default([]),
});

const PROVIDERS: Record<"gemini" | "groq", AiGuideProvider> = {
  gemini: geminiProvider,
  groq: groqProvider,
};

const CACHE_TTL_DAYS = 14;

export function resolveConfiguredProvider(): AiGuideProvider | null {
  const preferred = process.env.AI_GUIDE_PROVIDER?.trim().toLowerCase();
  if (preferred === "gemini" && geminiProvider.isConfigured()) {
    return geminiProvider;
  }
  if (preferred === "groq" && groqProvider.isConfigured()) {
    return groqProvider;
  }
  if (geminiProvider.isConfigured()) return PROVIDERS.gemini;
  if (groqProvider.isConfigured()) return PROVIDERS.groq;
  return null;
}

export function buildGuidePrompt(input: GuideGenerationInput): string {
  const kindLabel = input.platformSlug === "psn" ? "PlayStation Trophy" : "Xbox Achievement";
  const valueLabel =
    input.platformSlug === "psn"
      ? input.trophyTier
        ? `Tier: ${input.trophyTier}`
        : "Tier: unknown"
      : input.gamerscore !== null
      ? `Gamerscore: ${input.gamerscore}G`
      : "Gamerscore: unknown";

  return [
    `Produce a concise, original, step-by-step unlock guide for this ${kindLabel}.`,
    `Game: ${input.gameTitle}`,
    `Title: ${input.achievementTitle}`,
    `Official description: ${input.achievementDescription ?? "Not provided (possibly hidden or unavailable)"}`,
    valueLabel,
    `Hidden in platform UI: ${input.isHidden ? "yes" : "no"}`,
    "",
    "Rules:",
    "- Do NOT copy copyrighted walkthrough text verbatim; write concise original instructions.",
    "- Separate verifiedFacts (directly stated by the official description/metadata) from aiInferences (strategy/advice from general knowledge).",
    "- If you are not sure how to unlock it or information is missing, set status to \"incomplete\" or \"unavailable\" and confidence to \"low\".",
    "- Never assume an achievement is missable or difficulty-locked without clear support; use null when unsure.",
    "- Set containsSpoilers=true if the guidance mentions late-game story events, endings, or hidden plot twists.",
    "",
    "Return ONLY valid JSON with these keys:",
    `{
  "status": "available" | "incomplete" | "unavailable",
  "summary": string | null,
  "steps": string[],
  "prerequisites": string[],
  "stage": "story" | "missable" | "collectible" | "difficulty" | "multiplayer" | "post_game" | "cleanup" | "unknown",
  "isMissable": boolean | null,
  "difficultyRequirement": string | null,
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

export async function generateAchievementGuide(params: {
  gameTitle: string;
  platformSlug: "psn" | "xbox";
  achievementTitle: string;
  achievementDescription: string | null;
  trophyTier: "bronze" | "silver" | "gold" | "platinum" | null;
  gamerscore: number | null;
  isHidden: boolean;
}): Promise<AiGuideResult> {
  const now = new Date();
  const sources = buildReferenceSources({
    gameTitle: params.gameTitle,
    achievementTitle: params.achievementTitle,
    platformSlug: params.platformSlug,
  });

  const provider = resolveConfiguredProvider();
  if (!provider) {
    return {
      provider: "unavailable",
      modelName: null,
      status: "unavailable",
      summary:
        "No AI guide provider is configured on the server. Add GEMINI_API_KEY or GROQ_API_KEY to enable automated guides.",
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
      sources,
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      errorMessage: "AI provider not configured.",
    };
  }

  try {
    const prompt = buildGuidePrompt({
      ...params,
      sources,
      sourceNotes: [],
    });

    const { text, modelName } = await provider.generate(prompt);
    const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const rawJson = JSON.parse(cleaned) as unknown;
    const parsed = aiOutputSchema.parse(rawJson);

    return {
      provider: provider.name,
      modelName,
      status: parsed.status,
      summary: parsed.summary,
      steps: parsed.steps,
      prerequisites: parsed.prerequisites,
      stage: parsed.stage,
      isMissable: parsed.isMissable,
      difficultyRequirement: parsed.difficultyRequirement,
      containsSpoilers: parsed.containsSpoilers,
      confidence: parsed.confidence,
      verifiedFacts: parsed.verifiedFacts,
      aiInferences: parsed.aiInferences,
      sources,
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "AI guide generation failed.";
    return {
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
      sources,
      retrievedAt: now.toISOString(),
      expiresAt: buildExpiresAt(now),
      errorMessage: msg,
    };
  }
}
