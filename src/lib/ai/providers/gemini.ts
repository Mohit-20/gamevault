import { rankAndFilterGroundedSources } from "@/lib/ai/research";
import type {
  AiGuideProvider,
  AiProviderGenerateResult,
  ConnectionTestResult,
  GuideSource,
} from "@/lib/ai/types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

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

function extractGroundingData(json: GeminiGenerateResponse): {
  sources: GuideSource[];
  snippets: string[];
} {
  const meta = json.candidates?.[0]?.groundingMetadata;
  const chunks = meta?.groundingChunks ?? [];
  const supports = meta?.groundingSupports ?? [];

  // Attribute grounded snippet text lengths back to their cited chunk index.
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

  const rawSources: Array<{ title?: string; url?: string; excerptLength?: number }> = [];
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

async function callGeminiEndpoint(params: {
  endpoint: string;
  apiKey: string;
  prompt: string;
  useSearchGrounding: boolean;
}): Promise<Response> {
  const body: Record<string, unknown> = {
    contents: [{ parts: [{ text: params.prompt }] }],
    generationConfig: params.useSearchGrounding
      ? { temperature: 0.15, maxOutputTokens: 2048 }
      : {
          temperature: 0.15,
          maxOutputTokens: 2048,
          responseMimeType: "application/json",
        },
  };

  if (params.useSearchGrounding) {
    // Official Gemini API native Google Search grounding tool.
    // Omit responseMimeType when tools is enabled for maximum model compatibility.
    body.tools = [{ google_search: {} }];
  }

  return fetch(params.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": params.apiKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
  });
}

export const geminiProvider: AiGuideProvider = {
  name: "gemini",
  defaultModel: DEFAULT_GEMINI_MODEL,
  async generate(prompt, credentials, options): Promise<AiProviderGenerateResult> {
    const apiKey = credentials.apiKey.trim();
    if (!apiKey) {
      throw new Error("Gemini API key is missing.");
    }
    const modelName = credentials.modelName?.trim() || DEFAULT_GEMINI_MODEL;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;

    const wantGrounding = options?.useSearchGrounding !== false;
    let res = await callGeminiEndpoint({
      endpoint,
      apiKey,
      prompt,
      useSearchGrounding: wantGrounding,
    });

    // If a custom/older model rejects the google_search tool, retry once without it.
    if (wantGrounding && res.status === 400) {
      const errText = await res.clone().text().catch(() => "");
      const isToolError = /google_search|tool|grounding|mime/i.test(errText);
      if (isToolError) {
        console.warn(
          `[GameVault Gemini] google_search grounding rejected for model "${modelName}"; retrying without grounding.`
        );
        res = await callGeminiEndpoint({
          endpoint,
          apiKey,
          prompt,
          useSearchGrounding: false,
        });
      }
    }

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

    const json = (await res.json()) as GeminiGenerateResponse;
    const text =
      json.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? "")
        .join("")
        .trim() ?? "";

    if (!text) {
      throw new Error("Gemini returned an empty response.");
    }

    const { sources, snippets } = extractGroundingData(json);
    return {
      text,
      modelName,
      groundedSources: sources,
      groundedSnippets: snippets,
    };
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
