import { beforeAll, afterAll, it, expect } from "vitest";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { fin, sample } from "../helpers/finance";
import { readReport } from "../../src/lib/reporting/service";
import { readPayments } from "../../src/lib/payments/queries";
import { globalSearch } from "../../src/lib/search/service";
import { D, sum } from "../../src/lib/trading/math";
beforeAll(initFixture);
afterAll(() => db.$disconnect());

it("BR-01 batch open invoices return outstanding posted invoices per customer", async () => {
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  const posted = await fin({ type: "postInvoice", id: draft.id });
  const other = await sample();
  const r = (await readPayments(owner, "open-invoices", {
    ids: [f.customer.id, other.customer.id],
  })) as Record<string, { id: string; outstanding: unknown }[]>;
  expect(Object.keys(r).sort()).toEqual(
    [f.customer.id, other.customer.id].sort(),
  );
  expect(r[f.customer.id].map((i) => i.id)).toContain(posted.id);
  expect(D(String(r[f.customer.id][0].outstanding)).toFixed(2)).toBe(
    "19000.00",
  );
  expect(r[other.customer.id]).toEqual([]);
  await expect(
    readPayments(owner, "open-invoices", { ids: [] }),
  ).rejects.toThrow("Choose 1-50 customers");
  await expect(
    readPayments(owner, "open-invoices", {
      ids: Array.from({ length: 51 }, (_, i) => "c" + i),
    }),
  ).rejects.toThrow("Choose 1-50 customers");
});

it("BR-02 dashboard carries previous-period summary and consistent changes", async () => {
  const r = await readReport(owner, "dashboard", { preset: "week" });
  const cur = r.summary as Record<string, string>,
    prev = r.previousSummary as Record<string, string>,
    changes = r.changes as Record<string, string>;
  expect(Object.keys(prev).sort()).toEqual(Object.keys(cur).sort());
  for (const k of Object.keys(cur))
    expect(changes[k], k).toBe(D(cur[k]).minus(prev[k]).toFixed(2));
});

it("BR-03 receivables ageing buckets reconcile and list top overdue customers", async () => {
  const r = await readReport(owner, "receivables-ageing", { preset: "today" });
  const rows = r.rows as { bucket: string; outstanding: string }[];
  expect(rows.map((x) => x.bucket)).toEqual([
    "0-30",
    "31-60",
    "61-90",
    "90+",
    "Unaged opening",
  ]);
  const main = (await readReport(owner, "dashboard", { preset: "today" }))
    .summary as Record<string, string>;
  expect(sum(rows.map((x) => x.outstanding)).toFixed(2)).toBe(
    main.customerOutstanding,
  );
  expect(Array.isArray(r.topOverdue)).toBe(true);
  await expect(readReport(driver, "receivables-ageing")).rejects.toThrow(
    "Financial report forbidden",
  );
});

it("BR-04 global search finds records by role and hides everything from drivers", async () => {
  const f = await sample();
  const { code } = await db.customer.findUniqueOrThrow({
    where: { id: f.customer.id },
  });
  const hits = await globalSearch(owner, code);
  const hit = hits.find((h) => h.id === f.customer.id);
  expect(hit?.kind).toBe("Customers");
  expect(hit?.href).toBe("/customers?id=" + f.customer.id);
  expect(await globalSearch(driver, code)).toEqual([]);
  await expect(globalSearch(owner, "x")).rejects.toThrow(
    "Search 2-80 characters",
  );
});
