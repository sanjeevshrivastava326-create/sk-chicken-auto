// Model providers for Ask AI. "gemini" uses the Google AI Studio REST API
// (free tier available); "mock" is deterministic for tests and demos.

export type Part =
  | { text: string }
  | { functionCall: { name: string; args?: Record<string, unknown> } }
  | {
      functionResponse: {
        name: string;
        response: Record<string, unknown>;
      };
    };
export type Turn = { role: "user" | "model"; parts: Part[] };

export interface AiProvider {
  generate(input: {
    system: string;
    contents: Turn[];
    tools: unknown[];
  }): Promise<Part[]>;
}

export class AiError extends Error {
  status: number;
  constructor(message: string, status = 503) {
    super(message);
    this.status = status;
  }
}

export class GeminiProvider implements AiProvider {
  private key: string;
  private model: string;
  private fetcher: typeof fetch;
  constructor(key: string, model: string, fetcher: typeof fetch = fetch) {
    this.key = key;
    this.model = model;
    this.fetcher = fetcher;
  }
  async generate(input: {
    system: string;
    contents: Turn[];
    tools: unknown[];
  }) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const res = await this.fetcher(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.key,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: input.system }] },
        contents: input.contents,
        tools: [{ functionDeclarations: input.tools }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1200 },
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (res.status === 429)
      throw new AiError(
        "Ask AI is busy (free daily limit reached). Try again in a minute or tomorrow.",
        429,
      );
    if (!res.ok) throw new AiError("Ask AI is unavailable right now.", 503);
    const body = (await res.json()) as {
      candidates?: { content?: { parts?: Part[] } }[];
    };
    const parts = body.candidates?.[0]?.content?.parts;
    if (!parts?.length) throw new AiError("Ask AI returned no answer.", 502);
    return parts;
  }
}

// Mock: always reads today's dashboard once, then answers from its summary.
export class MockAiProvider implements AiProvider {
  async generate(input: { contents: Turn[] }): Promise<Part[]> {
    const last = input.contents[input.contents.length - 1];
    const response = last.parts.find(
      (p): p is Extract<Part, { functionResponse: unknown }> =>
        "functionResponse" in p,
    );
    if (!response)
      return [
        {
          functionCall: {
            name: "get_report",
            args: { report: "dashboard", preset: "today" },
          },
        },
      ];
    const r = response.functionResponse.response as {
      result?: { summary?: Record<string, unknown> };
      error?: string;
    };
    if (r.error) return [{ text: "I could not read that report: " + r.error }];
    const s = r.result?.summary ?? {};
    const lines = Object.entries(s)
      .slice(0, 6)
      .map(([k, v]) => `- ${k}: ${String(v)}`);
    return [{ text: "Today's summary (demo answer):\n" + lines.join("\n") }];
  }
}

export function aiProvider(
  env: Record<string, string | undefined> = process.env,
): AiProvider | null {
  const kind = env.AI_PROVIDER ?? (env.GEMINI_API_KEY ? "gemini" : "");
  if (kind === "mock") return new MockAiProvider();
  if (kind === "gemini" && env.GEMINI_API_KEY)
    return new GeminiProvider(
      env.GEMINI_API_KEY,
      env.GEMINI_MODEL || "gemini-2.5-flash",
    );
  return null;
}
