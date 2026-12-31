import type { AiGuideProvider } from "@/lib/ai/types";

const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export const groqProvider: AiGuideProvider = {
  name: "groq",
  isConfigured: () => Boolean(process.env.GROQ_API_KEY?.trim()),
  async generate(prompt: string) {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("GROQ_API_KEY is not configured.");
    }
    const modelName = process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: modelName,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "You are a factual gaming trophy/achievement guide assistant. Return valid JSON only. Never invent verified facts.",
          },
          { role: "user", content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(20000),
      cache: "no-store",
    });

    if (res.status === 429) {
      throw new Error("Groq rate limit reached. Try again later.");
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
    return { text, modelName };
  },
};
