import type {
  AiGuideProvider,
  AiProviderGenerateResult,
  ConnectionTestResult,
} from "@/lib/ai/types";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

const PER_ATTEMPT_TIMEOUT_MS = 16_000;
const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;

const modelsCache = new Map<string, { models: string[]; expiresAt: number }>();

interface GroqModelsListResponse {
  data?: Array<{ id?: string; active?: boolean }>;
}

function scoreGroqModel(id: string): number {
  const lower = id.toLowerCase();
  if (/whisper|tts|orpheus|playai|guard|embed|audio|safeguard|prompt-guard|moderation/.test(lower)) {
    return 999;
  }
  if (/llama-3\.3-70b/.test(lower)) return 0;
  if (/llama-4|llama-3\.1-70b|llama-3\.3/.test(lower)) return 1;
  if (/gpt-oss-120b|qwen.*32b|deepseek/.test(lower)) return 2;
  if (/llama-3\.1-8b|llama-3|gpt-oss-20b|qwen|gemma/.test(lower)) return 3;
  return 4;
}

async function listAvailableGroqModels(apiKey: string): Promise<string[]> {
  const cacheKey = `${apiKey.length}:${apiKey.slice(-6)}`;
  const cached = modelsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.models;
  }

  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(6_000),
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as GroqModelsListResponse;
    const ranked = (json.data ?? [])
      .filter((m) => m.id && m.active !== false)
      .map((m) => m.id!)
      .filter((id) => scoreGroqModel(id) < 999)
      .sort((a, b) => scoreGroqModel(a) - scoreGroqModel(b));

    modelsCache.set(cacheKey, {
      models: ranked,
      expiresAt: Date.now() + MODELS_CACHE_TTL_MS,
    });
    return ranked;
  } catch {
    return [];
  }
}

async function callGroqEndpoint(params: {
  modelName: string;
  apiKey: string;
  prompt: string;
}): Promise<Response> {
  return fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.modelName,
      temperature: 0.35,
      max_tokens: 3000,
      messages: [
        {
          role: "system",
          content:
            "You are an experienced gaming guide assistant answering just like a helpful conversational AI. Give thorough, clear, practical step-by-step trophy and achievement walkthroughs using natural language and clean Markdown headings. Never merely restate the official description, and do not invent details when information is unavailable.",
        },
        { role: "user", content: params.prompt },
      ],
    }),
    signal: AbortSignal.timeout(PER_ATTEMPT_TIMEOUT_MS),
    cache: "no-store",
  });
}

export const groqProvider: AiGuideProvider = {
  name: "groq",
  defaultModel: DEFAULT_GROQ_MODEL,
  async generate(prompt, credentials): Promise<AiProviderGenerateResult> {
    const apiKey = credentials.apiKey.trim();
    if (!apiKey) {
      throw new Error("Groq API key is missing.");
    }

    const primaryModel = credentials.modelName?.trim() || DEFAULT_GROQ_MODEL;
    const triedModels = new Set<string>();
    const modelQueue: string[] = [primaryModel];
    let queueExpanded = false;
    let lastError = "Groq service is temporarily unavailable.";

    while (modelQueue.length > 0 && triedModels.size < 3) {
      const modelName = modelQueue.shift()!;
      if (triedModels.has(modelName)) continue;
      triedModels.add(modelName);

      let res: Response;
      try {
        res = await callGroqEndpoint({ modelName, apiKey, prompt });
      } catch {
        lastError = `Groq (${modelName}) timed out or could not be reached.`;
        continue;
      }

      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = json.choices?.[0]?.message?.content?.trim() ?? "";
        if (text) {
          return { text, modelName, groundedSources: [] };
        }
        lastError = "Groq returned an empty response.";
        continue;
      }

      if (res.status === 401 || res.status === 403) {
        throw new Error("Groq API key was rejected. Update it in Settings.");
      }
      if (res.status === 404 || res.status === 400) {
        lastError = `Groq model "${modelName}" is unavailable (${res.status}).`;
      } else if (res.status === 429) {
        lastError = "Groq rate limit reached. Try again later.";
      } else if (res.status >= 500) {
        lastError = "Groq service is temporarily unavailable.";
      } else {
        lastError = `Groq request failed (${res.status}).`;
      }

      // Auto-discover live available Groq chat models when the default model 404s or fails.
      if (!queueExpanded && triedModels.size < 3) {
        queueExpanded = true;
        const available = await listAvailableGroqModels(apiKey);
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
        provider: "groq",
        status: null,
        errorType: "invalid",
        message: "Please enter a Groq API key.",
      };
    }

    try {
      const res = await fetch("https://api.groq.com/openai/v1/models", {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });

      if (res.ok) {
        return {
          ok: true,
          provider: "groq",
          status: res.status,
          message: "Connected to Groq successfully.",
        };
      }
      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          provider: "groq",
          status: res.status,
          errorType: "auth",
          message: "Invalid Groq API key or access denied.",
        };
      }
      if (res.status === 429) {
        return {
          ok: false,
          provider: "groq",
          status: res.status,
          errorType: "rate_limit",
          message: "Groq rate limit reached. Wait a moment and try again.",
        };
      }
      if (res.status >= 500) {
        return {
          ok: false,
          provider: "groq",
          status: res.status,
          errorType: "outage",
          message: "Groq is temporarily unavailable. Try again later.",
        };
      }
      return {
        ok: false,
        provider: "groq",
        status: res.status,
        errorType: "invalid",
        message: `Unexpected Groq response (${res.status}).`,
      };
    } catch {
      return {
        ok: false,
        provider: "groq",
        status: null,
        errorType: "network",
        message: "Could not reach Groq. Check your connection and try again.",
      };
    }
  },
};
