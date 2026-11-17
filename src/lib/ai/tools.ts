import { z } from "zod";
import { readReport } from "@/lib/reporting/service";
import { reportNames } from "@/lib/reporting/names";
import { globalSearch } from "@/lib/search/service";
import { date } from "@/lib/trading/validation";

// The only things Ask AI can do: read existing, permission-checked reports and
// run the global search. No SQL, no writes, no commands.

export type Source = {
  tool: string;
  report?: string;
  from?: string;
  to?: string;
  generatedAt: string;
};

export type ToolResult = { data: unknown; source: Source };

const reportArgs = z
  .object({
    report: z.enum(reportNames),
    preset: z.enum(["today", "week", "month", "custom"]).default("today"),
    from: date.optional(),
    to: date.optional(),
  })
  .strict();
const searchArgs = z.object({ query: z.string().min(2).max(80) }).strict();

export const toolDeclarations = [
  {
    name: "get_report",
    description:
      "Read one SK Chicken business report for a period. Dates are Asia/Kolkata business dates (YYYY-MM-DD). Use preset 'custom' with from/to for other periods. Returns summary figures, rows and warnings.",
    parameters: {
      type: "object",
      properties: {
        report: {
          type: "string",
          enum: [...reportNames],
          description:
            "dashboard=sales/profit/collections/cash summary; sales; collections; customer-outstanding; supplier-outstanding; receivables-ageing; invoice-ageing; supplier-ageing; inventory; gross-profit; operating-profit; customer-margin; product-margin; trip-contribution; vehicle-contribution; expense-category; driver-expenses; cash-custody; deposits; shortages; daily-closing; exceptions; comparison",
        },
        preset: {
          type: "string",
          enum: ["today", "week", "month", "custom"],
        },
        from: { type: "string", description: "YYYY-MM-DD, custom only" },
        to: { type: "string", description: "YYYY-MM-DD, custom only" },
      },
      required: ["report"],
    },
  },
  {
    name: "search_records",
    description:
      "Find customers, products, orders or posted invoices by name, code, mobile or reference.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

const MAX_CHARS = 24_000;
export function compact(data: unknown): unknown {
  const text = JSON.stringify(data);
  if (text.length <= MAX_CHARS) return data;
  // Keep summary-level information; trim long row lists.
  const o = data as Record<string, unknown>;
  const trimmed: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o))
    trimmed[k] = Array.isArray(v) ? v.slice(0, 40) : v;
  trimmed.note = "Row lists were truncated to the first 40 entries.";
  const again = JSON.stringify(trimmed);
  return again.length <= MAX_CHARS
    ? trimmed
    : { note: "Report too large", preview: again.slice(0, MAX_CHARS) };
}

export async function runTool(
  actorId: string,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  if (name === "get_report") {
    const a = reportArgs.parse(args ?? {});
    const r = await readReport(actorId, a.report, {
      preset: a.preset,
      from: a.from,
      to: a.to,
    });
    const range = r.range as { from: string; to: string };
    return {
      data: compact(r),
      source: {
        tool: name,
        report: a.report,
        from: range.from,
        to: range.to,
        generatedAt: String(r.generatedAt),
      },
    };
  }
  if (name === "search_records") {
    const a = searchArgs.parse(args ?? {});
    return {
      data: await globalSearch(actorId, a.query),
      source: { tool: name, generatedAt: new Date().toISOString() },
    };
  }
  throw new Error("Unknown tool " + name);
}
