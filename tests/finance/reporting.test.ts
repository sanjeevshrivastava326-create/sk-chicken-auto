import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { fin, sample } from "../helpers/finance";
import { readReport } from "../../src/lib/reporting/service";
import { reportNames } from "../../src/lib/reporting/names";
import { D, businessDate, sum } from "../../src/lib/trading/math";
import { reportCsv } from "../../src/lib/reporting/export";
beforeAll(initFixture);
afterAll(() => db.$disconnect());
const options = { preset: "today" };
const evidence = "Synthetic profitability evidence";
it("REP-01 sales19000 cost2500 gross16500 expense2000 operating14500; credit preserves COGS", async () => {
  const before = await readReport(owner, "dashboard", options),
    b = before.summary as Record<string, string>;
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  await fin({ type: "postInvoice", id: draft.id });
  const e = await fin(
    {
      type: "draftExpense",
      reference: randomUUID(),
      categoryId: "expense-category-1",
      date: businessDate(),
      incurredAt: new Date().toISOString(),
      description: "Contribution fuel",
      amount: "2000",
      source: "PERSONAL",
      tripId: f.load.trip.id,
      paidById: driver,
      evidence,
    },
    driver,
  );
  for (const [sequence, action] of [
    [0, "SUBMITTED"],
    [1, "APPROVED"],
    [2, "POSTED"],
  ] as const)
    await fin(
      {
        type: "expenseAction",
        id: e.id,
        expectedSequence: sequence,
        action,
        reason: "Verified operating expense",
        evidence,
      },
      action === "SUBMITTED" ? driver : owner,
    );
  const after = await readReport(owner, "dashboard", options),
    a = after.summary as Record<string, string>;
  expect(D(a.invoicedSales).minus(b.invoicedSales).toFixed(2)).toBe("19000.00");
  expect(D(a.costOfGoodsSold).minus(b.costOfGoodsSold).toFixed(2)).toBe(
    "2500.00",
  );
  expect(D(a.grossProfit).minus(b.grossProfit).toFixed(2)).toBe("16500.00");
  expect(D(a.operatingProfit).minus(b.operatingProfit).toFixed(2)).toBe(
    "14500.00",
  );
  for (const [report, key] of [
    ["trip-contribution", f.load.trip.id],
    [
      "vehicle-contribution",
      (await db.trip.findUniqueOrThrow({ where: { id: f.load.trip.id } }))
        .vehicle,
    ],
  ] as const) {
    const result = await readReport(owner, report, options);
    const row = (result.rows as Record<string, string>[]).find(
      (r) => r.name === key,
    )!;
    expect(row).toBeDefined();
    if (report === "trip-contribution") {
      expect(row.sales).toBe("19000.00");
      expect(row.cogs).toBe("2500.00");
      expect(row.directExpenses).toBe("2000.00");
      expect(row.contribution).toBe("14500.00");
    }
  }
  await fin({
    type: "creditInvoice",
    invoiceId: draft.id,
    net: "100",
    date: businessDate(),
    reason: "Price correction without physical return",
    evidence,
  });
  const credit = (await readReport(owner, "dashboard", options))
    .summary as Record<string, string>;
  expect(D(credit.grossProfit).minus(a.grossProfit).toFixed(2)).toBe("-100.00");
  expect(credit.costOfGoodsSold).toBe(a.costOfGoodsSold);
});
it("REP-02 every report executes; ledger, ageing, contribution and exported totals reconcile", async () => {
  for (const n of reportNames) {
    const r = await readReport(owner, n, options);
    expect(Array.isArray(r.rows), n).toBe(true);
    expect(reportCsv(r)).toContain("Generated");
  }
  const main = (await readReport(owner, "dashboard", options))
    .summary as Record<string, string>;
  for (const [report, key, column] of [
    ["sales", "invoicedSales", "netSales"],
    ["expense-category", "operatingExpenses", "amount"],
    ["customer-outstanding", "customerOutstanding", "amount"],
    ["invoice-ageing", "customerOutstanding", "outstanding"],
    ["receivables-ageing", "customerOutstanding", "outstanding"],
    ["supplier-outstanding", "supplierOutstanding", "amount"],
    ["supplier-ageing", "supplierOutstanding", "outstanding"],
    ["product-margin", "invoicedSales", "sales"],
  ] as const) {
    const r = await readReport(owner, report, options);
    expect(
      sum((r.rows as Record<string, string>[]).map((x) => x[column])).toFixed(
        2,
      ),
      report,
    ).toBe(main[key]);
  }
});
it("REP-03 company profit/export sources forbidden to Driver, own dashboard omits profit", async () => {
  await expect(readReport(driver, "operating-profit", options)).rejects.toThrow(
    "forbidden",
  );
  const r = await readReport(driver, "dashboard", options);
  expect(r.summary).toBeUndefined();
  expect(r).toHaveProperty("ownCash");
});
