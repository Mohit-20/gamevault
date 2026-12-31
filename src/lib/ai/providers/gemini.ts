import type { AiGuideProvider } from "@/lib/ai/types";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export const geminiProvider: AiGuideProvider = {
  name: "gemini",
  isConfigured: () => Boolean(process.env.GEMINI_API_KEY?.trim()),
  async generate(prompt: string) {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }
    const modelName = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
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

    if (res.status === 429) {
      throw new Error("Gemini rate limit reached. Try again later.");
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
};
