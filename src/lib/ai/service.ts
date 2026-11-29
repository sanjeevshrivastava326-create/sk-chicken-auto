import { z } from "zod";
import { db } from "@/lib/db";
import { check } from "@/lib/trading/validation";
import { businessDate } from "@/lib/trading/math";
import {
  aiProvider,
  AiError,
  type AiProvider,
  type Part,
  type Turn,
} from "./provider";
import { runTool, toolDeclarations, type Source } from "./tools";

export const askSchema = z
  .object({
    question: z.string().trim().min(2).max(500),
    history: z
      .array(
        z
          .object({
            role: z.enum(["user", "model"]),
            text: z.string().max(4000),
          })
          .strict(),
      )
      .max(10)
      .default([]),
  })
  .strict();

const MAX_STEPS = 5;

export function systemPrompt(today: string) {
  return [
    "You are SK Chicken's assistant: a knowledgeable, friendly expert like ChatGPT, working for the owner of SK Chicken, a wholesale and retail chicken supplier in Kurla, Mumbai.",
    "Two kinds of questions: (1) about HIS business (sales, receipts, shops, dues, payments, drivers, expenses, purchases, staff, salary, profit, shrinkage) — use the tools and answer only from tool results, never invent his figures; (2) anything else — general knowledge, poultry farming and broiler health, market and business advice, maths, writing messages or letters, translation, health, law basics, technology — answer fully from your own knowledge, like a top expert, without calling tools.",
    "For general questions be genuinely helpful and complete. For time-sensitive facts (today's market rates, news, new laws) say your knowledge may be out of date and suggest checking a current source.",
    `Today's business date is ${today} (Asia/Kolkata). Money is Indian Rupees; write amounts like ₹12,450.00.`,
    "For deliveries, kg, sales, cash/UPI, credit, shop dues, drivers, expenses and PROFIT use get_delivery_book. Its profit block matches the app's Profit page: monthSoFar.profit is after purchases, expenses and salary; for a day or week give periodProfitBeforeSalary and say salary is counted monthly. Never use get_report for profit: those reports cover older accounting modules that are not used and show zero.",
    "If his business data does not contain the answer, say so plainly.",
    "When a profit figure is below zero, call it a loss and give the amount without a minus sign (for example: loss of ₹56,913.54), never 'profit -₹…'.",
    "Always state the period the numbers cover. Mention any warnings such as 'profit is provisional'.",
    "You cannot create, change or delete anything (orders, invoices, payments, messages). If asked, explain the user must do it on the relevant screen.",
    "Reply in the user's language: English, Hindi (Devanagari) or Hinglish (Hindi in Latin script), matching how they wrote.",
    "Format with Markdown: a direct one-line answer first, then short sections, bullet or numbered lists, and a table when comparing figures. Business figure answers stay short; general answers can be as long as needed, but no filler.",
  ].join("\n");
}

// Simple per-user limiter to protect the free model quota.
const recent = new Map<string, number[]>();
/** Clears the limiter (tests ask many questions in a row). */
export const resetRateLimit = () => recent.clear();
export function rateLimit(userId: string, now = Date.now(), perMinute = 8) {
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  check(list.length < perMinute, "Too many questions; wait a minute", 429);
  list.push(now);
  recent.set(userId, list);
}

export async function askAi(
  actorId: string,
  input: unknown,
  provider: AiProvider | null = aiProvider(),
) {
  const { question, history } = askSchema.parse(input);
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(actor?.active, "Unauthorised", 401);
  check(actor.role === "OWNER", "Ask AI is for the owner only", 403);
  check(provider, "Ask AI is not set up. Add GEMINI_API_KEY to .env.", 503);
  rateLimit(actorId);

  const contents: Turn[] = [
    ...history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
    { role: "user", parts: [{ text: question }] },
  ];
  const sources: Source[] = [];
  const system = systemPrompt(businessDate(new Date()));
  for (let step = 0; step < MAX_STEPS; step++) {
    const parts = await provider.generate({
      system,
      contents,
      tools: toolDeclarations,
    });
    const calls = parts.filter(
      (p): p is Extract<Part, { functionCall: unknown }> => "functionCall" in p,
    );
    if (!calls.length) {
      const answer = parts
        .map((p) => ("text" in p ? p.text : ""))
        .join("")
        .trim();
      if (!answer) throw new AiError("Ask AI returned no answer.", 502);
      return { answer, sources, answeredAt: new Date().toISOString() };
    }
    contents.push({ role: "model", parts });
    const responses: Part[] = [];
    for (const c of calls) {
      try {
        const r = await runTool(
          actorId,
          c.functionCall.name,
          c.functionCall.args,
        );
        sources.push(r.source);
        responses.push({
          functionResponse: {
            name: c.functionCall.name,
            response: { result: r.data },
          },
        });
      } catch (e) {
        responses.push({
          functionResponse: {
            name: c.functionCall.name,
            response: {
              error: e instanceof Error ? e.message.slice(0, 300) : "failed",
            },
          },
        });
      }
    }
    contents.push({ role: "user", parts: responses });
  }
  throw new AiError(
    "The question needed too many steps; ask something simpler.",
    422,
  );
}
