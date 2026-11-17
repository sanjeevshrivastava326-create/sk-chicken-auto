import { beforeAll, afterAll, it, expect } from "vitest";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { askAi } from "../../src/lib/ai/service";
import { runTool } from "../../src/lib/ai/tools";
import { MockAiProvider, type AiProvider } from "../../src/lib/ai/provider";
import { readReport } from "../../src/lib/reporting/service";
beforeAll(initFixture);
afterAll(() => db.$disconnect());

it("AI-01 owner answer is grounded in a dated report source", async () => {
  const r = await askAi(
    owner,
    { question: "How much did we sell today?" },
    new MockAiProvider(),
  );
  expect(r.sources).toHaveLength(1);
  const s = r.sources[0];
  expect(s.report).toBe("dashboard");
  expect(s.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(s.to).toBe(s.from);
  const report = await readReport(owner, "dashboard", { preset: "today" });
  const first = Object.entries(report.summary as Record<string, unknown>)[0];
  expect(r.answer).toContain(`${first[0]}: ${String(first[1])}`);
});

it("AI-02 only the owner can ask", async () => {
  await expect(
    askAi(driver, { question: "sales?" }, new MockAiProvider()),
  ).rejects.toMatchObject({ status: 403 });
  const sales = await db.user.findFirst({
    where: { role: "SALES", active: true },
  });
  const accountant = await db.user.findFirst({
    where: { role: "ACCOUNTANT", active: true },
  });
  for (const u of [sales, accountant].filter(Boolean))
    await expect(
      askAi(u!.id, { question: "sales?" }, new MockAiProvider()),
    ).rejects.toMatchObject({ status: 403 });
});

it("AI-03 tools are read-only and validated", async () => {
  await expect(
    runTool(owner, "run_sql", { sql: 'DELETE FROM "Invoice"' }),
  ).rejects.toThrow("Unknown tool");
  await expect(
    runTool(owner, "get_report", { report: "users" }),
  ).rejects.toThrow();
  await expect(
    runTool(owner, "get_report", { report: "sales", sql: "x" }),
  ).rejects.toThrow();
  // Report permission checks still apply underneath the tool.
  await expect(
    runTool(driver, "get_report", { report: "gross-profit" }),
  ).rejects.toThrow("Financial report forbidden");
});

it("AI-04 tool errors go back to the model instead of failing the answer", async () => {
  const calls: unknown[] = [];
  const provider: AiProvider = {
    async generate({ contents }) {
      calls.push(contents.at(-1));
      if (calls.length === 1)
        return [
          {
            functionCall: {
              name: "get_report",
              args: {
                report: "sales",
                preset: "custom",
                from: "2099-01-01",
                to: "2099-01-02",
              },
            },
          },
        ];
      return [{ text: "No data for future dates." }];
    },
  };
  const r = await askAi(owner, { question: "sales in 2099?" }, provider);
  expect(r.answer).toBe("No data for future dates.");
  expect(r.sources).toEqual([]);
  expect(JSON.stringify(calls[1])).toContain("Invalid reporting dates");
});

it("AI-05 rejects empty or oversized questions and runaway tool loops", async () => {
  await expect(
    askAi(owner, { question: "x" }, new MockAiProvider()),
  ).rejects.toThrow();
  await expect(
    askAi(owner, { question: "a".repeat(501) }, new MockAiProvider()),
  ).rejects.toThrow();
  const loop: AiProvider = {
    async generate() {
      return [
        { functionCall: { name: "search_records", args: { query: "zz" } } },
      ];
    },
  };
  await expect(
    askAi(owner, { question: "loop forever" }, loop),
  ).rejects.toMatchObject({
    status: 422,
  });
});
