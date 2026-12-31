import type { AiGuideProvider, ConnectionTestResult } from "@/lib/ai/types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const geminiProvider: AiGuideProvider = {
  name: "gemini",
  defaultModel: DEFAULT_GEMINI_MODEL,
  async generate(prompt, credentials) {
    const apiKey = credentials.apiKey.trim();
    if (!apiKey) {
      throw new Error("Gemini API key is missing.");
    }
    const modelName = credentials.modelName?.trim() || DEFAULT_GEMINI_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    });

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error("Gemini API key was rejected. Update it in Settings.");
    }
    if (res.status === 429) {
      throw new Error("Gemini rate limit reached. Try again later.");
    }
    if (res.status >= 500) {
      throw new Error("Gemini service is temporarily unavailable.");
    }
    if (!res.ok) {
      throw new Error(`Gemini request failed (${res.status}).`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
    if (!text) {
      throw new Error("Gemini returned an empty response.");
    }
    return { text, modelName };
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
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
        method: "GET",
        headers: {
          "x-goog-api-key": apiKey,
        },
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
      });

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
