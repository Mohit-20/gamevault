export type AiProviderName = "gemini" | "groq" | "openai" | "unavailable";

export type UserAiProviderSlug = "gemini" | "groq";

export interface UserAiProviderConfig {
  provider: UserAiProviderSlug;
  apiKey: string;
  modelName?: string | null;
}

export interface UserAiProviderSafe {
  provider: UserAiProviderSlug;
  modelName: string | null;
  keyHint: string;
  status: "connected" | "error" | "disconnected";
  lastTestedAt: string | null;
  lastError: string | null;
  updatedAt: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  provider: UserAiProviderSlug;
  status: number | null;
  message: string;
  errorType?: "auth" | "rate_limit" | "network" | "outage" | "invalid";
}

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
  sourceKind?: "grounded" | "search";
}

export interface GuideGenerationInput {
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
  sources: GuideSource[];
  sourceNotes: string[];
}

export interface AiGuideResult {
  achievementId?: string;
  gameId?: string;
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
  missionOrLocation?: string | null;
  proTips?: string[];
  commonMistakes?: string[];
  postGameAvailable?: boolean | null;
  multiplePlaythroughsRequired?: boolean | null;
  estimatedDifficulty?: string | null;
}

export interface AiProviderGenerateResult {
  text: string;
  modelName: string;
  groundedSources?: GuideSource[];
}

export interface AiGuideProvider {
  name: UserAiProviderSlug;
  defaultModel: string;
  generate: (
    prompt: string,
    credentials: { apiKey: string; modelName?: string | null },
    options?: { useSearchGrounding?: boolean }
  ) => Promise<AiProviderGenerateResult>;
  testConnection: (apiKey: string) => Promise<ConnectionTestResult>;
}
