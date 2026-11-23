import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { executeBook } from "../../src/lib/book/service";
import {
  dayTotals,
  driverSummaries,
  listReceipts,
  shopDue,
  shopStatement,
} from "../../src/lib/book/queries";
import { businessDate } from "../../src/lib/trading/math";
import { runTool } from "../../src/lib/ai/tools";

beforeAll(initFixture);
afterAll(() => db.$disconnect());

const sig = "data:image/png;base64," + "iVBORw0KGgo".repeat(40);
const book = (actor: string, c: Record<string, unknown>) =>
  executeBook(actor, c) as unknown as Promise<Record<string, string>>;
let shopId = "";
const cashOf = async (id: string) =>
  Number((await driverSummaries({ driverId: id }))[0].cashInHand);

it("BK-01 owner adds a shop with its own rate and old due", async () => {
  const r = await book(owner, {
    type: "createShop",
    name: "BK Test Shop " + randomUUID().slice(0, 6),
    mobile: "9876543210",
    rate: "180",
    openingDue: "500",
    whatsappConsent: true,
  });
  shopId = r.id;
  expect(r.code).toMatch(/^S\d{4,}$/);
  expect((await shopDue(shopId)).toFixed(2)).toBe("500.00");
  await expect(
    book(driver, {
      type: "createShop",
      name: "Driver shop",
      mobile: "9876543211",
      rate: "150",
      openingDue: "10",
    }),
  ).rejects.toMatchObject({ status: 403 });
});

it("BK-02 driver receipt: mixed payment, rest becomes due, numbered, idempotent", async () => {
  const requestId = randomUUID();
  const before = await cashOf(driver);
  const cmd = {
    type: "createReceipt",
    requestId,
    customerId: shopId,
    kg: "12.5",
    rate: "185",
    cash: "1000",
    upi: "1000",
    upiRef: "4821",
    signature: sig,
    signedBy: "Shop owner",
  };
  const r = await book(driver, cmd);
  expect(r.number).toMatch(/^R\d{5,}$/);
  expect(r.amount).toBe("2312.50");
  expect((await book(driver, cmd)).id).toBe(r.id); // same request saved once
  expect((await shopDue(shopId)).toFixed(2)).toBe("812.50");
  expect((await cashOf(driver)) - before).toBeCloseTo(1000, 2);
  const [row] = await listReceipts(
    { id: driver, role: "DRIVER" },
    { id: r.id },
  );
  expect(row.shopRate).toBe("180.00"); // rate change is recorded
  expect(row.rate).toBe("185.00");
  expect(row.date).toBe(businessDate());
  const outbox = await db.notificationOutbox.findMany({
    where: { sourceId: r.id },
  });
  expect(outbox.map((o) => o.kind)).toEqual(
    process.env.WHATSAPP_PROVIDER ? ["DELIVERY_RECEIPT"] : [],
  );
});

it("BK-03 receipts are refused without signature or when overpaid", async () => {
  const base = {
    type: "createReceipt",
    customerId: shopId,
    kg: "1",
    rate: "100",
    cash: "0",
    upi: "0",
    signature: sig,
    signedBy: "x",
  };
  await expect(
    book(driver, { ...base, requestId: randomUUID(), signature: "" }),
  ).rejects.toThrow();
  await expect(
    book(driver, { ...base, requestId: randomUUID(), cash: "60", upi: "50" }),
  ).rejects.toMatchObject({ status: 422 });
});

it("BK-04 drivers see only their own receipts", async () => {
  const theirs = await listReceipts(
    { id: driver, role: "DRIVER" },
    { driverId: owner },
  );
  expect(theirs.every((r) => r.driverId === driver)).toBe(true);
});

it("BK-05 due payment cannot exceed the due and lowers it", async () => {
  await expect(
    book(driver, {
      type: "collectDue",
      requestId: randomUUID(),
      customerId: shopId,
      cash: "900",
      upi: "0",
    }),
  ).rejects.toMatchObject({ status: 422 });
  const p = await book(driver, {
    type: "collectDue",
    requestId: randomUUID(),
    customerId: shopId,
    cash: "312.50",
    upi: "500",
  });
  expect(p.number).toMatch(/^P\d{5,}$/);
  expect(p.due).toBe("0.00");
  expect((await shopDue(shopId)).toFixed(2)).toBe("0.00");
  const st = await shopStatement(shopId);
  expect(st!.lines[0].balance).toBe("0.00");
});

it("BK-06 expenses, advance and handover move the driver's cash in hand", async () => {
  const start = await cashOf(driver);
  await book(owner, {
    type: "giveAdvance",
    requestId: randomUUID(),
    driverId: driver,
    amount: "1000",
  });
  await book(driver, {
    type: "addExpense",
    requestId: randomUUID(),
    category: "PETROL",
    amount: "300",
    note: "5 L",
  });
  expect((await cashOf(driver)) - start).toBeCloseTo(700, 2);
  const h = await book(driver, {
    type: "handover",
    requestId: randomUUID(),
    amount: "500",
  });
  expect((await cashOf(driver)) - start).toBeCloseTo(700, 2); // counts only once confirmed
  await expect(
    book(driver, {
      type: "handover",
      requestId: randomUUID(),
      amount: String(start + 10000),
    }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    book(driver, { type: "confirmHandover", id: h.id }),
  ).rejects.toMatchObject({ status: 403 });
  await book(owner, { type: "confirmHandover", id: h.id });
  expect((await cashOf(driver)) - start).toBeCloseTo(200, 2);
  await expect(
    book(driver, {
      type: "giveAdvance",
      requestId: randomUUID(),
      driverId: driver,
      amount: "5",
    }),
  ).rejects.toMatchObject({ status: 403 });
});

it("BK-07 owner cancels a receipt with a reason; it leaves the due and totals", async () => {
  const r = await book(driver, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    kg: "2",
    rate: "100",
    cash: "0",
    upi: "0",
    signature: sig,
    signedBy: "x",
  });
  const t1 = await dayTotals(businessDate(), driver);
  expect((await shopDue(shopId)).toFixed(2)).toBe("200.00");
  await expect(
    book(driver, { type: "cancelReceipt", id: r.id, reason: "wrong kg" }),
  ).rejects.toMatchObject({ status: 403 });
  await book(owner, { type: "cancelReceipt", id: r.id, reason: "wrong kg" });
  expect((await shopDue(shopId)).toFixed(2)).toBe("0.00");
  const t2 = await dayTotals(businessDate(), driver);
  expect(Number(t1.sales) - Number(t2.sales)).toBeCloseTo(200, 2);
  await expect(
    book(owner, { type: "cancelReceipt", id: r.id, reason: "again" }),
  ).rejects.toMatchObject({ status: 409 });
});

it("BK-08 Ask AI reads the delivery book for today", async () => {
  const r = await runTool(owner, "get_delivery_book", { preset: "today" });
  const d = r.data as {
    totals: { receipts: number; kg: string };
    range: { from: string };
  };
  expect(r.source.report).toBe("delivery-book");
  expect(d.range.from).toBe(businessDate());
  expect(d.totals.receipts).toBeGreaterThan(0);
});

it("BK-09 owner enters a paper receipt, due payment and expense for a driver on an earlier day", async () => {
  const day = new Date(businessDate() + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() - 2);
  const earlier = day.toISOString().slice(0, 10);
  const start = await cashOf(driver);
  const r = await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    driverId: driver,
    date: earlier,
    kg: "5",
    rate: "180",
    cash: "500",
    upi: "0",
    paperSigned: true,
    signedBy: "Shop owner (paper)",
  });
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.driverId).toBe(driver);
  expect(row.date).toBe(earlier);
  expect(row.paperSigned).toBe(true);
  expect(row.enteredBy).not.toBeNull();
  await book(owner, {
    type: "collectDue",
    requestId: randomUUID(),
    customerId: shopId,
    collectorId: driver,
    date: earlier,
    cash: "100",
    upi: "0",
  });
  await book(owner, {
    type: "addExpense",
    requestId: randomUUID(),
    driverId: driver,
    date: earlier,
    category: "FOOD",
    amount: "50",
  });
  // Cash taken by the driver counts in his hand even though the owner typed it.
  expect((await cashOf(driver)) - start).toBeCloseTo(550, 2);
});

it("BK-10 drivers cannot enter for others, earlier days or paper receipts; owner limits hold", async () => {
  const base = {
    type: "createReceipt",
    customerId: shopId,
    kg: "1",
    rate: "100",
    cash: "0",
    upi: "0",
    signedBy: "x",
  };
  const yesterday = new Date(businessDate() + "T00:00:00Z");
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const y = yesterday.toISOString().slice(0, 10);
  await expect(
    book(driver, { ...base, requestId: randomUUID(), signature: sig, date: y }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(driver, {
      ...base,
      requestId: randomUUID(),
      signature: sig,
      driverId: owner,
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(driver, { ...base, requestId: randomUUID(), paperSigned: true }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(owner, { ...base, requestId: randomUUID() }),
  ).rejects.toMatchObject({ status: 422 }); // no signature, not paper
  const future = new Date(businessDate() + "T00:00:00Z");
  future.setUTCDate(future.getUTCDate() + 1);
  await expect(
    book(owner, {
      ...base,
      requestId: randomUUID(),
      paperSigned: true,
      date: future.toISOString().slice(0, 10),
    }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    book(owner, {
      ...base,
      requestId: randomUUID(),
      paperSigned: true,
      date: "2020-01-01",
    }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    book(driver, {
      type: "addExpense",
      requestId: randomUUID(),
      category: "FOOD",
      amount: "5",
      date: y,
    }),
  ).rejects.toMatchObject({ status: 403 });
});

it("BK-11 owner dates advances and handovers, and marks a receipt confirmed for the shop", async () => {
  const d = new Date(businessDate() + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 3);
  const earlier = d.toISOString().slice(0, 10);
  const start = await cashOf(driver);
  await book(owner, {
    type: "giveAdvance",
    requestId: randomUUID(),
    driverId: driver,
    amount: "300",
    date: earlier,
  });
  await book(owner, {
    type: "handover",
    requestId: randomUUID(),
    driverId: driver,
    amount: "200",
    date: earlier,
  });
  expect((await cashOf(driver)) - start).toBeCloseTo(100, 2);
  await expect(
    book(driver, {
      type: "handover",
      requestId: randomUUID(),
      amount: "1",
      date: earlier,
    }),
  ).rejects.toMatchObject({ status: 403 });
  const r = await book(driver, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    kg: "1",
    rate: "100",
    cash: "100",
    upi: "0",
    signature: sig,
    signedBy: "x",
  });
  await expect(
    book(driver, { type: "confirmReceipt", id: r.id }),
  ).rejects.toMatchObject({ status: 403 });
  await book(owner, { type: "confirmReceipt", id: r.id });
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.confirmedVia).toBe("OWNER");
  await expect(
    book(owner, { type: "confirmReceipt", id: r.id }),
  ).rejects.toMatchObject({ status: 409 });
});
