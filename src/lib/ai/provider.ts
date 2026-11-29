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

// Statuses worth another try: busy/overloaded (429, 500, 503) or a model
// Google has retired or withheld from this key (404).
const RETRYABLE = new Set([404, 429, 500, 503]);
// A model that just failed as busy is skipped for a few minutes, so every step
// of a question does not wait on it again before falling back.
const COOL_DOWN_MS = 5 * 60_000;
const sharedCooldown = new Map<string, number>();

export class GeminiProvider implements AiProvider {
  private key: string;
  private models: string[];
  private fetcher: typeof fetch;
  private pause: (ms: number) => Promise<void>;
  private cooldown: Map<string, number>;
  constructor(
    key: string,
    models: string | string[],
    fetcher: typeof fetch = fetch,
    pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    cooldown = new Map<string, number>(),
  ) {
    this.key = key;
    this.models = [...new Set(Array.isArray(models) ? models : [models])];
    this.fetcher = fetcher;
    this.pause = pause;
    this.cooldown = cooldown;
  }
  private call(model: string, body: string, ms = 30_000) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    return this.fetcher(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": this.key,
      },
      body,
      signal: AbortSignal.timeout(ms),
    });
  }
  async generate(input: {
    system: string;
    contents: Turn[];
    tools: unknown[];
  }) {
    // Model parts are sent back unchanged on the next step, which keeps
    // Gemini's thought signatures that tool calls depend on.
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: input.system }] },
      contents: input.contents,
      tools: [{ functionDeclarations: input.tools }],
      // Low thinking: the answers are lookups and plain advice, and every
      // extra second of thinking is a second the owner stares at the screen.
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: 8192,
        thinkingConfig: { thinkingLevel: "low" },
      },
    });
    const plain = body.replace(',"thinkingConfig":{"thinkingLevel":"low"}', "");
    let last = 0;
    const now = Date.now();
    const cool = (m: string) => (this.cooldown.get(m) ?? 0) > now;
    // Models in cool-down go last; they are still tried if nothing else works.
    const order = [
      ...this.models.filter((m) => !cool(m)),
      ...this.models.filter(cool),
    ];
    for (const model of order)
      for (let attempt = 0; attempt < 2; attempt++) {
        // A model with a fallback behind it gets less time before moving on.
        const last_ = model === order[order.length - 1];
        let res = await this.call(model, body, last_ ? 30_000 : 12_000).catch(
          () => null,
        );
        // A model that does not know thinking levels gets the plain request.
        // Any other rejected request is not sent again.
        if (
          res?.status === 400 &&
          /thinking/i.test(await res.clone().text().catch(() => ""))
        )
          res = await this.call(model, plain, last_ ? 30_000 : 12_000).catch(
            () => null,
          );
        last = res?.status ?? 0;
        if (res?.ok) {
          this.cooldown.delete(model);
          const json = (await res.json()) as {
            candidates?: { content?: { parts?: Part[] } }[];
          };
          const parts = json.candidates?.[0]?.content?.parts;
          if (!parts?.length)
            throw new AiError("Ask AI returned no answer.", 502);
          return parts;
        }
        if (res && !RETRYABLE.has(res.status)) break;
        if (model !== order[order.length - 1]) {
          // Busy or slow: rest this model and go to the next one now,
          // instead of making the owner wait through retries.
          this.cooldown.set(model, Date.now() + COOL_DOWN_MS);
          break;
        }
        if (last === 404) break;
        await this.pause(1500 * (attempt + 1));
      }
    if (last === 429)
      throw new AiError(
        "Ask AI is busy (free limit reached). Try again in a minute or tomorrow.",
        429,
      );
    throw new AiError(
      "Ask AI is unavailable right now. Try again shortly.",
      503,
    );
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
      [
        env.GEMINI_MODEL || "gemini-flash-latest",
        env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite",
      ],
      fetch,
      undefined,
      sharedCooldown,
    );
  return null;
}
