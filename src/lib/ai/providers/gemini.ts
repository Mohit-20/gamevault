import { rankAndFilterGroundedSources } from "@/lib/ai/research";
import type {
  AiGuideProvider,
  AiProviderGenerateResult,
  ConnectionTestResult,
  GuideSource,
} from "@/lib/ai/types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

const PER_ATTEMPT_TIMEOUT_MS = 14_000;
const GROUNDED_ATTEMPT_TIMEOUT_MS = 12_000;
const TOTAL_GEMINI_BUDGET_MS = 34_000;
const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;

const modelsCache = new Map<string, { models: string[]; expiresAt: number }>();

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      webSearchQueries?: string[];
      groundingChunks?: Array<{
        web?: { uri?: string; title?: string };
      }>;
      groundingSupports?: Array<{
        segment?: { text?: string };
        groundingChunkIndices?: number[];
      }>;
    };
  }>;
  error?: { message?: string };
}

interface GeminiModelsListResponse {
  models?: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>;
}

function extractGroundingData(json: GeminiGenerateResponse): {
  sources: GuideSource[];
  snippets: string[];
} {
  const meta = json.candidates?.[0]?.groundingMetadata;
  const chunks = meta?.groundingChunks ?? [];
  const supports = meta?.groundingSupports ?? [];

  const chunkExcerptLength = new Map<number, number>();
  const snippets: string[] = [];
  const seenSnippets = new Set<string>();

  for (const support of supports) {
    const text = support.segment?.text?.trim();
    if (!text || text.length < 20) continue;
    for (const idx of support.groundingChunkIndices ?? []) {
      chunkExcerptLength.set(
        idx,
        (chunkExcerptLength.get(idx) ?? 0) + text.length
      );
    }
    if (!seenSnippets.has(text) && snippets.length < 6) {
      seenSnippets.add(text);
      snippets.push(text);
    }
  }

  const rawSources: Array<{
    title?: string;
    url?: string;
    excerptLength?: number;
  }> = [];
  chunks.forEach((chunk, idx) => {
    if (chunk.web?.uri) {
      rawSources.push({
        title: chunk.web.title,
        url: chunk.web.uri,
        excerptLength: chunkExcerptLength.get(idx),
      });
    }
  });

  return {
    sources: rankAndFilterGroundedSources(rawSources),
    snippets,
  };
}

function scoreModelCandidate(name: string): number {
  const lower = name.toLowerCase();
  if (/image|tts|audio|live|embed|imagen|veo|robotics|computer/.test(lower)) {
    return 999;
  }
  if (/flash-lite/.test(lower) && !/preview/.test(lower)) return 1;
  if (/flash/.test(lower) && !/thinking|preview/.test(lower)) return 0;
  if (/flash-lite/.test(lower)) return 2;
  if (/flash/.test(lower)) return 3;
  if (/pro/.test(lower) && !/preview/.test(lower)) return 4;
  return 5;
}

async function listAvailableGeminiModels(apiKey: string): Promise<string[]> {
  // Never store raw API key as cache key; use simple non-secret suffix length hash.
  const cacheKey = `${apiKey.length}:${apiKey.slice(-6)}`;
  const cached = modelsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.models;
  }

  try {
    const res = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models",
      {
        method: "GET",
        headers: { "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(6_000),
        cache: "no-store",
      }
    );
    if (!res.ok) return [];
    const json = (await res.json()) as GeminiModelsListResponse;
    const ranked = (json.models ?? [])
      .filter(
        (m) =>
          m.name?.startsWith("models/gemini-") &&
          (m.supportedGenerationMethods ?? []).includes("generateContent")
      )
      .map((m) => m.name!.replace(/^models\//, ""))
      .filter((name) => scoreModelCandidate(name) < 999)
      .sort((a, b) => scoreModelCandidate(a) - scoreModelCandidate(b));

    modelsCache.set(cacheKey, {
      models: ranked,
      expiresAt: Date.now() + MODELS_CACHE_TTL_MS,
    });
    return ranked;
  } catch {
    return [];
  }
}

async function callGeminiEndpoint(params: {
  modelName: string;
  apiKey: string;
  prompt: string;
  useSearchGrounding: boolean;
  timeoutMs: number;
}): Promise<Response> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.modelName)}:generateContent`;
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: params.prompt }] }],
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 4096,
    },
  };

  if (params.useSearchGrounding) {
    body.tools = [{ google_search: {} }];
  }

  return fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(params.timeoutMs),
    cache: "no-store",
  });
}

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === "TimeoutError" ||
    err.name === "AbortError" ||
    /timeout|aborted/i.test(err.message)
  );
}

export const geminiProvider: AiGuideProvider = {
  name: "gemini",
  defaultModel: DEFAULT_GEMINI_MODEL,
  async generate(prompt, credentials, options): Promise<AiProviderGenerateResult> {
    const apiKey = credentials.apiKey.trim();
    if (!apiKey) {
      throw new Error("Gemini API key is missing.");
    }

    const startedAt = Date.now();
    const primaryModel = credentials.modelName?.trim() || DEFAULT_GEMINI_MODEL;
    const wantGrounding = options?.useSearchGrounding !== false;

    const triedModels = new Set<string>();
    const modelQueue: string[] = [primaryModel];
    let queueExpanded = false;
    let lastError = "Gemini service is temporarily unavailable.";

    const remainingMs = () => TOTAL_GEMINI_BUDGET_MS - (Date.now() - startedAt);

    while (modelQueue.length > 0 && triedModels.size < 3 && remainingMs() > 2_500) {
      const modelName = modelQueue.shift()!;
      if (triedModels.has(modelName)) continue;
      triedModels.add(modelName);

      // Build attempt modes: try grounded first (if enabled), then non-grounded fallback on same model.
      const modes = wantGrounding ? [true, false] : [false];

      for (const useGrounding of modes) {
        const rem = remainingMs();
        if (rem <= 2_500) break;

        const timeoutMs = Math.min(
          useGrounding ? GROUNDED_ATTEMPT_TIMEOUT_MS : PER_ATTEMPT_TIMEOUT_MS,
          rem
        );

        let res: Response;
        try {
          res = await callGeminiEndpoint({
            modelName,
            apiKey,
            prompt,
            useSearchGrounding: useGrounding,
            timeoutMs,
          });
        } catch (err) {
          lastError = isTimeoutError(err)
            ? `Gemini (${modelName}) timed out.`
            : "Could not reach Google Gemini.";
          // If grounded call timed out, immediately retry non-grounded on same model!
          continue;
        }

        if (res.ok) {
          const json = (await res.json()) as GeminiGenerateResponse;
          const text =
            json.candidates?.[0]?.content?.parts
              ?.map((part) => part.text ?? "")
              .join("")
              .trim() ?? "";

          if (text) {
            const { sources, snippets } = extractGroundingData(json);
            return {
              text,
              modelName,
              groundedSources: sources,
              groundedSnippets: snippets,
            };
          }
          lastError = "Gemini returned an empty response.";
          continue;
        }

        if (res.status === 401 || res.status === 403) {
          throw new Error("Gemini API key was rejected. Update it in Settings.");
        }

        if (res.status === 400) {
          const errText = await res.clone().text().catch(() => "");
          const isToolError = /google_search|tool|grounding|mime/i.test(errText);
          if (useGrounding && isToolError) {
            continue; // Retry non-grounded on same model.
          }
          throw new Error("Gemini API key or request was rejected.");
        }

        if (res.status === 404) {
          lastError = `Gemini model "${modelName}" is unavailable (404).`;
          break; // Don't waste time retrying non-grounded on a missing model; move to next model.
        }

        if (res.status === 429) {
          lastError = "Gemini rate limit reached. Try again later.";
          // If grounded call hit 429, immediately try non-grounded on the same model!
          if (useGrounding) continue;
          break; // Otherwise move to next model candidate (e.g. flash-lite).
        }

        if (res.status >= 500) {
          lastError = "Gemini service is temporarily unavailable.";
          if (useGrounding) continue;
          break;
        }

        lastError = `Gemini request failed (${res.status}).`;
        break;
      }

      // Expand fallback queue lazily using live /v1beta/models once after the primary fails.
      if (!queueExpanded && triedModels.size < 3 && remainingMs() > 3_500) {
        queueExpanded = true;
        const available = await listAvailableGeminiModels(apiKey);
        for (const candidate of available) {
          if (!triedModels.has(candidate) && !modelQueue.includes(candidate)) {
            modelQueue.push(candidate);
          }
          if (modelQueue.length >= 4) break;
        }
      }
    }

    throw new Error(lastError);
  },

  async testConnection(rawKey: string): Promise<ConnectionTestResult> {
    const apiKey = rawKey.trim();
    if (!apiKey) {
      return {
        ok: false,
        provider: "gemini",
        status: null,
        errorType: "invalid",
        message: "Please enter a Gemini API key.",
      };
    }

    try {
      const res = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models",
        {
          method: "GET",
          headers: {
            "x-goog-api-key": apiKey,
          },
          signal: AbortSignal.timeout(10000),
          cache: "no-store",
        }
      );

      if (res.ok) {
        return {
          ok: true,
          provider: "gemini",
          status: res.status,
          message: "Connected to Google Gemini successfully.",
        };
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        return {
          ok: false,
          provider: "gemini",
          status: res.status,
          errorType: "auth",
          message: "Invalid Gemini API key or access denied.",
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          provider: "gemini",
          status: res.status,
          errorType: "rate_limit",
          message: "Gemini rate limit reached. Wait a moment and try again.",
        };
      }
      if (res.status >= 500) {
        return {
          ok: false,
          provider: "gemini",
          status: res.status,
          errorType: "outage",
          message: "Google Gemini is temporarily unavailable. Try again later.",
        };
      }
      return {
        ok: false,
        provider: "gemini",
        status: res.status,
        errorType: "invalid",
        message: `Unexpected Gemini response (${res.status}).`,
      };
    } catch {
      return {
        ok: false,
        provider: "gemini",
        status: null,
        errorType: "network",
        message: "Could not reach Google Gemini. Check your connection and try again.",
      };
    }
  },
};
