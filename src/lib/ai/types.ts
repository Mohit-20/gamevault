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
  name: UserAiProviderSlug;
  defaultModel: string;
  generate: (
    prompt: string,
    credentials: { apiKey: string; modelName?: string | null }
  ) => Promise<{ text: string; modelName: string }>;
  testConnection: (apiKey: string) => Promise<ConnectionTestResult>;
}
