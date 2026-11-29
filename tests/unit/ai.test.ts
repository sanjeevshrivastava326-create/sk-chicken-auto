import { describe, it, expect } from "vitest";
import {
  aiProvider,
  GeminiProvider,
  MockAiProvider,
  AiError,
} from "../../src/lib/ai/provider";
import { can, roles } from "../../src/lib/permissions";

describe("Ask AI provider", () => {
  it("is off unless configured", () => {
    expect(aiProvider({})).toBeNull();
    expect(aiProvider({ AI_PROVIDER: "gemini" })).toBeNull();
    expect(aiProvider({ AI_PROVIDER: "mock" })).toBeInstanceOf(MockAiProvider);
    expect(aiProvider({ GEMINI_API_KEY: "k" })).toBeInstanceOf(GeminiProvider);
  });

  it("is restricted to the owner", () => {
    for (const r of roles) expect(can(r, "ai")).toBe(r === "OWNER");
  });

  it("sends the key in a header, never the URL, with tool declarations", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fake = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "ok" }] } }],
        }),
      );
    }) as unknown as typeof fetch;
    const p = new GeminiProvider("secret-key", "gemini-2.5-flash", fake);
    const parts = await p.generate({
      system: "sys",
      contents: [{ role: "user", parts: [{ text: "hi" }] }],
      tools: [{ name: "get_report" }],
    });
    expect(parts).toEqual([{ text: "ok" }]);
    expect(seen!.url).not.toContain("secret-key");
    expect(seen!.url).toContain("models/gemini-2.5-flash:generateContent");
    expect(
      (seen!.init.headers as Record<string, string>)["x-goog-api-key"],
    ).toBe("secret-key");
    const body = JSON.parse(String(seen!.init.body));
    expect(body.tools[0].functionDeclarations[0].name).toBe("get_report");
    expect(body.systemInstruction.parts[0].text).toBe("sys");
  });

  it("maps quota errors to a friendly 429", async () => {
    const fake = (async () =>
      new Response("{}", { status: 429 })) as unknown as typeof fetch;
    const p = new GeminiProvider("k", "m", fake, async () => {});
    await expect(
      p.generate({ system: "", contents: [], tools: [] }),
    ).rejects.toMatchObject({ status: 429 } satisfies Partial<AiError>);
  });

  it("moves straight past a busy model to the next one (no waiting on retries)", async () => {
    const calls: string[] = [];
    const fake = (async (url: string) => {
      const model = url.split("/models/")[1]!.split(":")[0]!;
      calls.push(model);
      if (model === "busy") return new Response("{}", { status: 503 });
      if (model === "gone") return new Response("{}", { status: 404 });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "hi" }] } }],
        }),
      );
    }) as unknown as typeof fetch;
    const p = new GeminiProvider(
      "k",
      ["gone", "busy", "ok"],
      fake,
      async () => {},
    );
    const parts = await p.generate({ system: "", contents: [], tools: [] });
    expect(parts).toEqual([{ text: "hi" }]);
    expect(calls).toEqual(["gone", "busy", "ok"]);
  });

  it("does not retry a request Google rejects as invalid", async () => {
    let n = 0;
    const fake = (async () => {
      n++;
      return new Response("{}", { status: 400 });
    }) as unknown as typeof fetch;
    const p = new GeminiProvider("k", ["a"], fake, async () => {});
    await expect(
      p.generate({ system: "", contents: [], tools: [] }),
    ).rejects.toMatchObject({ status: 503 });
    expect(n).toBe(1);
  });

  it("retries once without the thinking setting when a model does not support it", async () => {
    const bodies: string[] = [];
    const fake = (async (_u: string, o: RequestInit) => {
      bodies.push(String(o.body));
      return bodies.length === 1
        ? new Response('{"error":{"message":"Unknown name thinkingLevel"}}', { status: 400 })
        : Response.json({ candidates: [{ content: { parts: [{ text: "ok" }] } }] });
    }) as unknown as typeof fetch;
    const p = new GeminiProvider("k", ["old"], fake, async () => {});
    expect(await p.generate({ system: "", contents: [], tools: [] })).toEqual([{ text: "ok" }]);
    expect(bodies[0]).toContain("thinkingLevel");
    expect(bodies[1]).not.toContain("thinking");
  });
});

describe("busy model memory", () => {
  it("skips a model that was just busy on the next question", async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      const model = url.split("/models/")[1]!.split(":")[0]!;
      calls.push(model);
      return model === "busy"
        ? new Response("{}", { status: 503 })
        : Response.json({
            candidates: [{ content: { parts: [{ text: "ok" }] } }],
          });
    }) as unknown as typeof fetch;
    const cooldown = new Map<string, number>();
    const p = new GeminiProvider(
      "k",
      ["busy", "spare"],
      fetcher,
      async () => {},
      cooldown,
    );
    const input = {
      system: "s",
      contents: [{ role: "user" as const, parts: [{ text: "q" }] }],
      tools: [],
    };
    await p.generate(input);
    expect(calls).toEqual(["busy", "spare"]);
    calls.length = 0;
    await p.generate(input);
    expect(calls).toEqual(["spare"]);
  });
});

describe("large reports", () => {
  it("AI-U9 a very large report keeps its summary figures for the answer", async () => {
    const { compact } = await import("../../src/lib/ai/tools");
    const big = {
      summary: { invoicedSales: "1234504.04", verifiedCollections: "10.00" },
      range: { from: "2026-11-28", to: "2026-11-28" },
      rows: Array.from({ length: 5000 }, (_, i) => ({
        id: "row-" + i,
        text: "x".repeat(200),
      })),
    };
    const out = compact(big) as { summary?: Record<string, string> };
    expect(out.summary?.invoicedSales).toBe("1234504.04");
  });
});
