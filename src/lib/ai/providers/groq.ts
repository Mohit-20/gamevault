import type {
  AiGuideProvider,
  AiProviderGenerateResult,
  ConnectionTestResult,
} from "@/lib/ai/types";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export const groqProvider: AiGuideProvider = {
  name: "groq",
  defaultModel: DEFAULT_GROQ_MODEL,
  async generate(prompt, credentials): Promise<AiProviderGenerateResult> {
    const apiKey = credentials.apiKey.trim();
    if (!apiKey) {
      throw new Error("Groq API key is missing.");
    }
    const modelName = credentials.modelName?.trim() || DEFAULT_GROQ_MODEL;

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelName,
        temperature: 0.35,
        max_tokens: 3000,
        messages: [
          {
            role: "system",
            content:
              "You are an experienced gaming guide assistant answering just like a helpful conversational AI. Give thorough, clear, practical step-by-step trophy and achievement walkthroughs using natural language and clean Markdown headings. Never merely restate the official description, and do not invent details when information is unavailable.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(25000),
      cache: "no-store",
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error("Groq API key was rejected. Update it in Settings.");
    }
    if (res.status === 429) {
      throw new Error("Groq rate limit reached. Try again later.");
    }
    if (res.status >= 500) {
      throw new Error("Groq service is temporarily unavailable.");
    }
    if (!res.ok) {
      throw new Error(`Groq request failed (${res.status}).`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    const text = json.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) {
      throw new Error("Groq returned an empty response.");
    }
    return { text, modelName, groundedSources: [] };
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
