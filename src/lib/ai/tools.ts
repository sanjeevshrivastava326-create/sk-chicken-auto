import { z } from "zod";
import { readReport } from "@/lib/reporting/service";
import { reportNames } from "@/lib/reporting/names";
import { globalSearch } from "@/lib/search/service";
import { date } from "@/lib/trading/validation";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";
import {
  driverSummaries,
  listDuePayments,
  listExpenses,
  listReceipts,
  listShops,
  listPurchases,
  listBusinessExpenses,
} from "@/lib/book/queries";
import { shrinkage } from "@/lib/book/math";
import { profitForMonth } from "@/lib/book/queries";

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
const bookArgs = z
  .object({
    preset: z
      .enum(["today", "yesterday", "week", "month", "custom"])
      .default("today"),
    from: date.optional(),
    to: date.optional(),
    shop: z.string().max(80).optional(),
  })
  .strict();

// Delivery book figures for a period: receipts, kg, cash/UPI/credit, dues
// collected, driver expenses and per-driver/per-shop breakdowns, plus each
// shop's current due and each driver's cash in hand.
async function deliveryBook(actorId: string, a: z.infer<typeof bookArgs>) {
  const today = businessDate();
  const range =
    a.preset === "custom" && a.from
      ? { from: a.from, to: a.to ?? a.from }
      : a.preset === "yesterday"
        ? { from: shift(today, -1), to: shift(today, -1) }
        : a.preset === "week"
          ? { from: shift(today, -6), to: today }
          : a.preset === "month"
            ? { from: today.slice(0, 8) + "01", to: today }
            : { from: today, to: today };
  const viewer = { id: actorId, role: "OWNER" };
  const [receipts, payments, expenses, shops, drivers, bought, shopCosts] =
    await Promise.all([
      listReceipts(viewer, { ...range, limit: 1000 }),
      listDuePayments(viewer, { ...range, limit: 1000 }),
      listExpenses(viewer, { ...range, limit: 1000 }),
      listShops({ q: a.shop }),
      driverSummaries(),
      listPurchases({ ...range, limit: 1000 }),
      listBusinessExpenses({ ...range, limit: 1000 }),
    ]);
  const live = receipts.filter((r) => !r.cancelledAt);
  const liveBuy = bought.filter((p) => !p.cancelledAt);
  const add = (xs: string[]) =>
    xs.reduce((s, x) => s + Number(x), 0).toFixed(2);
  const group = <T>(xs: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
    return [...m.entries()];
  };
  const livePay = payments.filter((p) => !p.cancelledAt);
  const liveExp = expenses.filter((e) => !e.cancelledAt);
  // The same profit as the Profit page: this month so far, after purchases,
  // driver and shop expenses and salary.
  const month = await profitForMonth(today.slice(0, 7), today);
  const periodBeforeSalary = (
    Number(add(live.map((r) => r.amount))) -
    Number(add(liveBuy.map((p) => p.amount))) -
    Number(add(liveExp.map((e) => e.amount))) -
    Number(add(shopCosts.filter((e) => !e.cancelledAt).map((e) => e.amount)))
  ).toFixed(2);
  return {
    range,
    profit: {
      periodProfitBeforeSalary: periodBeforeSalary,
      note: "periodProfitBeforeSalary = sales − chicken bought − driver expenses − shop & other expenses for this range. Salary is counted per month, in monthSoFar.",
      monthSoFar: {
        from: month.from,
        to: month.to,
        sales: month.sales,
        chickenBought: month.purchases,
        driverExpenses: month.driverExpenses,
        shopAndOtherExpenses: month.shopExpenses,
        salary: month.salaries,
        profit: month.profit,
      },
    },
    totals: {
      receipts: live.length,
      kg: add(live.map((r) => r.kg)),
      sales: add(live.map((r) => r.amount)),
      cashOnReceipts: add(live.map((r) => r.cash)),
      upiOnReceipts: add(live.map((r) => r.upi)),
      creditGiven: add(live.map((r) => r.due)),
      duesCollected: add(
        livePay.map((p) => String(Number(p.cash) + Number(p.upi))),
      ),
      driverExpenses: add(liveExp.map((e) => e.amount)),
      receiptsNotConfirmedByShop: live.filter((r) => !r.confirmedAt).length,
      receiptsWithRateChanged: live.filter(
        (r) => r.shopRate && r.shopRate !== r.rate,
      ).length,
      cancelledReceipts: receipts.length - live.length,
      shopAndOtherExpenses: add(
        shopCosts.filter((e) => !e.cancelledAt).map((e) => e.amount),
      ),
      chickenBoughtKg: add(liveBuy.map((p) => p.kg)),
      chickenBoughtAmount: add(liveBuy.map((p) => p.amount)),
      stillToPaySuppliers: add(liveBuy.map((p) => p.due)),
      shrinkagePercent:
        shrinkage(
          add(live.map((r) => r.kg)),
          add(liveBuy.map((p) => p.kg)),
        )?.toFixed(2) ?? null,
    },
    byDriver: group(live, (r) => r.driver).map(([driver, rs]) => ({
      driver,
      receipts: rs.length,
      kg: add(rs.map((r) => r.kg)),
      sales: add(rs.map((r) => r.amount)),
      cash: add(rs.map((r) => r.cash)),
      upi: add(rs.map((r) => r.upi)),
      credit: add(rs.map((r) => r.due)),
    })),
    expensesByDriverAndType: group(
      liveExp,
      (e) => e.driver + " · " + e.category,
    ).map(([k, es]) => ({
      driverAndType: k,
      count: es.length,
      amount: add(es.map((e) => e.amount)),
    })),
    byShop: group(live, (r) => r.shop)
      .map(([shop, rs]) => ({
        shop,
        receipts: rs.length,
        kg: add(rs.map((r) => r.kg)),
        sales: add(rs.map((r) => r.amount)),
      }))
      .sort((x, y) => Number(y.sales) - Number(x.sales))
      .slice(0, 30),
    shopDuesNow: shops
      .filter((s) => Number(s.due) > 0)
      .sort((x, y) => Number(y.due) - Number(x.due))
      .slice(0, 30)
      .map((s) => ({
        shop: s.name,
        due: s.due,
        rate: s.rate,
        lastDelivery: s.lastDelivery,
      })),
    totalShopDuesNow: add(shops.map((s) => s.due)),
    driverCashInHandNow: drivers.map((d) => ({
      driver: d.name,
      cashInHand: d.cashInHand,
      waitingHandover: d.pendingHandover,
    })),
  };
}

export const toolDeclarations = [
  {
    name: "get_delivery_book",
    description:
      "Main source for daily business: delivery receipts (kg, rate, sales), shop & other expenses (rent, electricity, ice, vehicle, miscellaneous), chicken bought from suppliers and shrinkage % ((kg sold − kg bought) ÷ kg bought × 100), how shops paid (cash, UPI, credit), dues collected, driver expenses (petrol, food, toll, repair), each shop's current due and each driver's cash in hand. Use this first for questions about deliveries, kg, sales, collections, dues, drivers or expenses.",
    parameters: {
      type: "object",
      properties: {
        preset: {
          type: "string",
          enum: ["today", "yesterday", "week", "month", "custom"],
        },
        from: { type: "string", description: "YYYY-MM-DD, custom only" },
        to: { type: "string", description: "YYYY-MM-DD, custom only" },
        shop: {
          type: "string",
          description: "Optional shop name filter for shop dues",
        },
      },
    },
  },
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
  if (JSON.stringify(trimmed).length <= MAX_CHARS) return trimmed;
  // Still too large: keep every summary figure and only a few rows, so the
  // answer can always use the totals.
  const small: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o))
    small[k] = Array.isArray(v) ? v.slice(0, 5) : v;
  small.note =
    "Large report: row lists cut to the first 5 entries; summary figures are complete.";
  const again = JSON.stringify(small);
  return again.length <= MAX_CHARS
    ? small
    : {
        note: "Report too large; summary only",
        summary: o.summary,
        range: o.range,
        warnings: o.warnings,
      };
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
  if (name === "get_delivery_book") {
    const a = bookArgs.parse(args ?? {});
    const data = await deliveryBook(actorId, a);
    return {
      data: compact(data),
      source: {
        tool: name,
        report: "delivery-book",
        from: data.range.from,
        to: data.range.to,
        generatedAt: new Date().toISOString(),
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
