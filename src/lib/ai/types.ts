export type AiProviderName = "gemini" | "groq" | "openai" | "unavailable";

export type HuntingStage =
  | "unassigned"
  | "story"
  | "missable"
  | "collectible"
  | "difficulty"
  | "multiplayer"
  | "post_game"
  | "cleanup";

export type GuideStage = Exclude<HuntingStage, "unassigned"> | "unknown";

export type GuideConfidence = "high" | "medium" | "low";

export type GuideStatus = "available" | "incomplete" | "unavailable";

export interface GuideSource {
  title: string;
  url: string;
  domain: string;
}

export interface GuideGenerationInput {
  gameTitle: string;
  platformSlug: "psn" | "xbox";
  achievementTitle: string;
  achievementDescription: string | null;
  trophyTier: "bronze" | "silver" | "gold" | "platinum" | null;
  gamerscore: number | null;
  isHidden: boolean;
  sources: GuideSource[];
  sourceNotes: string[];
}

export interface AiGuideResult {
  provider: AiProviderName;
  modelName: string | null;
  status: GuideStatus;
  summary: string | null;
  steps: string[];
  prerequisites: string[];
  stage: GuideStage;
  isMissable: boolean | null;
  difficultyRequirement: string | null;
  containsSpoilers: boolean;
  confidence: GuideConfidence;
  verifiedFacts: string[];
  aiInferences: string[];
  sources: GuideSource[];
  retrievedAt: string;
  expiresAt: string;
  errorMessage?: string;
}

export interface AiGuideProvider {
  name: Exclude<AiProviderName, "unavailable">;
  isConfigured: () => boolean;
  generate: (prompt: string) => Promise<{ text: string; modelName: string }>;
}
