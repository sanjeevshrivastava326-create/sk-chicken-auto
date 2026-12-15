import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { executeBook } from "../../src/lib/book/service";
import {
  dayTotals,
  driverSummaries,
  getSettings,
  listReceipts,
  listPurchases,
  listShops,
  listStaff,
  listTraders,
  partyBill,
  weekOf,
  weeklyParties,
  profitForMonth,
  salaryMonths,
  shopDue,
  shopStatement,
  listTraderReceipts,
  listTraderPayments,
  traderAccountId,
  traderReceipt,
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

it("BK-03 receipts need no signature (owner's choice) but are refused when overpaid or with a broken signature", async () => {
  const base = {
    type: "createReceipt",
    customerId: shopId,
    kg: "1",
    rate: "100",
    cash: "0",
    upi: "0",
  };
  // The owner removed the signature step: no signature, no "signed by".
  const r = await book(driver, { ...base, requestId: randomUUID() });
  expect(r.number).toMatch(/^R\d{5,}$/);
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.hasSignature).toBe(false);
  expect(row.signedBy).toBe("");
  // Undo it so this shop's due stays as the later tests expect.
  await book(owner, { type: "cancelReceipt", id: r.id, reason: "Test only" });
  // A signature that is sent must still be a real image.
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

it("BK-05 due payment lowers the due (extra would be advance: BK-ADV)", async () => {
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
  // No signature is needed any more (the owner removed that step).
  const unsigned = await book(owner, { ...base, requestId: randomUUID() });
  expect(unsigned.number).toMatch(/^R\d{5,}$/);
  await book(owner, {
    type: "cancelReceipt",
    id: unsigned.id,
    reason: "Test only",
  });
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

it("BK-12 owner saves receipt settings; a receipt carries the vehicle typed on it", async () => {
  await book(owner, {
    type: "saveSettings",
    businessName: "SK Chicken",
    address: "Kurla West, Mumbai",
    phone: "9000000000",
    upiId: "sk.test@axisbank",
    upiName: "SK CHICKEN",
    bankName: "Axis Bank",
    accountName: "SK Chicken",
    accountNumber: "123456789012",
    ifsc: "UTIB0000001",
    showBank: true,
    showUpiQr: true,
    footer: "Thank you",
    theme: "green",
  });
  const s = await getSettings();
  expect(s.upiId).toBe("sk.test@axisbank");
  expect(s.theme).toBe("green");
  await expect(
    book(driver, {
      type: "saveSettings",
      businessName: "Hacked",
      showBank: false,
      showUpiQr: false,
      theme: "red",
    }),
  ).rejects.toMatchObject({ status: 403 });

  const r = await book(driver, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    kg: "1",
    rate: "180",
    cash: "180",
    upi: "0",
    signature: sig,
    signedBy: "Shop owner",
  });
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.vehicle).toBe(""); // vehicle is optional
  const other = await book(driver, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    kg: "1",
    rate: "180",
    cash: "180",
    upi: "0",
    vehicle: "mh05zz0001",
    signature: sig,
    signedBy: "Shop owner",
  });
  const [row2] = await listReceipts(
    { id: owner, role: "OWNER" },
    { id: other.id },
  );
  expect(row2.vehicle).toBe("MH05ZZ0001"); // typed on the receipt, any driver
});

it("BK-13 payroll: absent marking, salary taken, cut, bonus, payment and cancel", async () => {
  const today = businessDate();
  const month = today.slice(0, 7);
  const { id } = await book(owner, {
    type: "addStaff",
    name: "Test Cleaner " + randomUUID().slice(0, 4),
    role: "CLEANER",
    mobile: "",
    monthlySalary: "12000",
    joinedOn: today,
  });
  // Absent is a toggle; marking twice keeps one absence, present removes it.
  for (const absent of [true, true])
    await book(owner, { type: "setAbsent", staffId: id, date: today, absent });
  expect((await listStaff(today, { id }))[0].absentToday).toBe(true);
  let [m] = await salaryMonths(month, { staffId: id });
  expect(m.absentDays).toBe(1);
  expect(m.balance).toBe("12000.00"); // no cut for absence
  await book(owner, {
    type: "setAbsent",
    staffId: id,
    date: today,
    absent: false,
  });
  expect((await listStaff(today, { id }))[0].absentToday).toBe(false);

  const entry = (kind: string, amount: string, note = "") =>
    book(owner, {
      type: "addSalaryEntry",
      requestId: randomUUID(),
      staffId: id,
      kind,
      amount,
      date: today,
      month,
      note,
    });
  await entry("ADVANCE", "2000");
  const cut = await entry("DEDUCTION", "300", "Crate broken");
  await entry("BONUS", "500");
  await entry("PAYMENT", "5000");
  await expect(entry("DEDUCTION", "100", "")).rejects.toMatchObject({
    status: 422,
  });
  [m] = await salaryMonths(month, { staffId: id });
  expect(m.balance).toBe("5200.00"); // 12000 + 500 − 2000 − 300 − 5000
  await book(owner, {
    type: "cancelSalaryEntry",
    id: cut.id,
    reason: "Found the crate",
  });
  [m] = await salaryMonths(month, { staffId: id });
  expect(m.deductions).toBe("0.00");
  expect(m.balance).toBe("5500.00");

  // Drivers cannot change payroll.
  await expect(
    book(driver, {
      type: "addSalaryEntry",
      requestId: randomUUID(),
      staffId: id,
      kind: "BONUS",
      amount: "1",
      date: today,
      month,
      note: "",
    }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(driver, { type: "setAbsent", staffId: id, date: today, absent: true }),
  ).rejects.toMatchObject({ status: 403 });
});

it("BK-14 absent days cut a fixed amount per day from the salary", async () => {
  const today = businessDate();
  const month = today.slice(0, 7);
  const { id } = await book(owner, {
    type: "addStaff",
    name: "Cut Test " + randomUUID().slice(0, 4),
    role: "HELPER",
    mobile: "",
    monthlySalary: "10000",
    absentCut: "400",
    joinedOn: month + "-01",
  });
  await book(owner, {
    type: "setAbsent",
    staffId: id,
    date: today,
    absent: true,
  });
  const [m] = await salaryMonths(month, { staffId: id });
  expect(m.absentDays).toBe(1);
  expect(m.absentCut).toBe("400.00");
  expect(m.balance).toBe("9600.00");
});

it("BK-15 owner records chicken bought; profit and shrinkage use it", async () => {
  const today = businessDate();
  const month = today.slice(0, 7);
  const before = await profitForMonth(month, today);
  const cmd = {
    type: "createPurchase",
    requestId: randomUUID(),
    supplier: "Test Farm",
    kg: "100",
    birds: 48,
    rate: "150",
    cash: "10000",
    upi: "0",
    note: "",
  };
  const r = await book(owner, cmd);
  expect(r.number).toMatch(/^B\d{5,}$/);
  expect(r.amount).toBe("15000.00");
  expect((await book(owner, cmd)).id).toBe(r.id); // saved once
  const [row] = (await listPurchases({ from: today, to: today })).filter(
    (p) => p.id === r.id,
  );
  expect(row.due).toBe("5000.00");
  const after = await profitForMonth(month, today);
  expect(Number(after.purchases) - Number(before.purchases)).toBeCloseTo(
    15000,
    2,
  );
  expect(Number(after.boughtKg) - Number(before.boughtKg)).toBeCloseTo(100, 3);
  expect(Number(after.profit) - Number(before.profit)).toBeCloseTo(-15000, 2);
  const expected =
    ((Number(after.soldKg) - Number(after.boughtKg)) / Number(after.boughtKg)) *
    100;
  expect(Number(after.shrinkage)).toBeCloseTo(expected, 1);

  await expect(
    book(driver, { ...cmd, requestId: randomUUID() }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(owner, { ...cmd, requestId: randomUUID(), cash: "20000" }),
  ).rejects.toMatchObject({ status: 422 });

  await book(owner, { type: "cancelPurchase", id: r.id, reason: "Wrong farm" });
  const undone = await profitForMonth(month, today);
  expect(undone.purchases).toBe(before.purchases);
});

it("BK-16 owner adds drivers without a login and enters their receipts; they cannot sign in", async () => {
  const name = "No Login " + randomUUID().slice(0, 4);
  const { id } = await book(owner, { type: "addDriver", name });
  const u = await db.user.findUniqueOrThrow({ where: { id } });
  expect(u.role).toBe("DRIVER");
  expect(u.email.endsWith("@no-login.invalid")).toBe(true);
  // No password means no way to sign in.
  expect(await db.account.count({ where: { userId: id } })).toBe(0);
  const r = await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: shopId,
    driverId: id,
    kg: "2",
    rate: "180",
    cash: "360",
    upi: "0",
    paperSigned: true,
    signedBy: "Shop owner",
  });
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.driverId).toBe(id);
  // A password without an email is refused; drivers cannot add drivers.
  await expect(
    book(owner, { type: "addDriver", name: "X Y", password: "a".repeat(12) }),
  ).rejects.toMatchObject({ status: 422 });
  await expect(
    book(driver, { type: "addDriver", name: "Sneaky" }),
  ).rejects.toMatchObject({ status: 403 });

  // A driver added from Staff & salary becomes a receipt driver too.
  const s = await book(owner, {
    type: "addStaff",
    name: "Staff Driver " + randomUUID().slice(0, 4),
    role: "DRIVER",
    mobile: "",
    monthlySalary: "15000",
    joinedOn: businessDate(),
    asDriver: true,
  });
  const staff = await db.staff.findUniqueOrThrow({ where: { id: s.id } });
  expect(staff.userId).toBeTruthy();
  const linked = await db.user.findUniqueOrThrow({
    where: { id: staff.userId! },
  });
  expect(linked).toMatchObject({ role: "DRIVER", name: staff.name });
});

it("BK-17 shop & other expenses are saved, counted in profit and cancellable; drivers cannot add them", async () => {
  const today = businessDate();
  const month = today.slice(0, 7);
  const before = await profitForMonth(month, today);
  const cmd = {
    type: "addBusinessExpense",
    requestId: randomUUID(),
    category: "miscellaneous",
    amount: "750",
    paidVia: "UPI",
    note: "Generator repair",
  };
  const r = await book(owner, cmd);
  expect((await book(owner, cmd)).id).toBe(r.id); // saved once
  const row = await db.businessExpense.findUniqueOrThrow({
    where: { id: r.id },
  });
  expect(row.category).toBe("Miscellaneous");
  const after = await profitForMonth(month, today);
  expect(Number(after.shopExpenses) - Number(before.shopExpenses)).toBeCloseTo(
    750,
    2,
  );
  expect(Number(after.profit) - Number(before.profit)).toBeCloseTo(-750, 2);
  await expect(
    book(driver, { ...cmd, requestId: randomUUID() }),
  ).rejects.toMatchObject({ status: 403 });
  await book(owner, {
    type: "cancelBusinessExpense",
    id: r.id,
    reason: "Typed twice",
  });
  expect((await profitForMonth(month, today)).shopExpenses).toBe(
    before.shopExpenses,
  );
});

it("BK-18 downloads: receipts, attendance, salary and profit reports carry the real figures", async () => {
  const { buildReport } = await import("../../src/lib/book/exports");
  const today = businessDate();
  const month = today.slice(0, 7);
  const viewer = { id: owner, role: "OWNER" };
  const range = { from: month + "-01", to: today };
  const receipts = await buildReport("receipts", viewer, range, today);
  expect(receipts.columns).toContain("Amount");
  expect(receipts.rows.length).toBeGreaterThan(0);
  const person = "Report Person " + randomUUID().slice(0, 4);
  const s = await book(owner, {
    type: "addStaff",
    name: person,
    role: "HELPER",
    mobile: "",
    monthlySalary: "9000",
    absentCut: "300",
    joinedOn: month + "-01",
  });
  await book(owner, {
    type: "setAbsent",
    staffId: s.id,
    date: today,
    absent: true,
  });
  const att = await buildReport("attendance", viewer, range, today);
  const me = att.rows.find((r) => r[0] === person)!;
  expect(me[Number(today.slice(8))]).toBe("A");
  expect(me.at(-1)).toBe(1); // absent days
  const sal = await buildReport("salary", viewer, range, today);
  const line = sal.rows.find((r) => r[0] === person)!;
  expect(line[3]).toBe(1);
  expect(line[4]).toBe(300);
  expect(line[9]).toBe(8700);
  const profit = await buildReport("profit", viewer, range, today);
  expect(profit.summary?.map((x) => x[0])).toContain("Shop & other expenses");
});

it("BK-19 rates change by shop and day: the next receipt starts at this shop's last rate; birds are kept", async () => {
  const name = "Rate Shop " + randomUUID().slice(0, 4);
  const { id: sid } = await book(owner, {
    type: "createShop",
    name,
    mobile: "9876500011",
    rate: "180",
    openingDue: "0",
  });
  const rateOf = async () => (await listShops({ id: sid }))[0].rate;
  expect(await rateOf()).toBe("180.00");
  const r = await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: sid,
    kg: "400.40",
    rate: "113",
    birds: 160,
    cash: "0",
    upi: "0",
    paperSigned: true,
    signedBy: "Owner",
  });
  expect(await rateOf()).toBe("113.00"); // today's rate is suggested next time
  const [row] = await listReceipts({ id: owner, role: "OWNER" }, { id: r.id });
  expect(row.birds).toBe(160);
  expect(row.amount).toBe("45245.20");
  await book(owner, { type: "setRate", customerId: sid, rate: "120" });
  expect(await rateOf()).toBe("120.00"); // the owner's newer rate wins
});

it("BK-20 a trader holds several shops; one payment is shared, the biggest due first, saved once", async () => {
  const tag = randomUUID().slice(0, 4);
  const { id: tid } = await book(owner, {
    type: "createTrader",
    name: "Trader " + tag,
    mobile: "9876500021",
    weeklyBill: true,
  });
  const shop = (name: string, openingDue: string) =>
    book(owner, {
      type: "createShop",
      name: name + " " + tag,
      mobile: "9876500022",
      rate: "100",
      openingDue,
      traderId: tid,
    });
  const { id: a } = await shop("Trader Shop A", "1000");
  const { id: b } = await shop("Trader Shop B", "300");
  await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: b,
    kg: "10",
    rate: "100",
    cash: "0",
    upi: "0",
    paperSigned: true,
  });
  const due = async () => (await listTraders({ id: tid }))[0].due;
  expect(await due()).toBe("2300.00");
  expect((await listShops({ traderId: tid })).map((s) => s.id).sort()).toEqual(
    [a, b].sort(),
  );
  const cmd = {
    type: "collectTrader",
    requestId: randomUUID(),
    traderId: tid,
    cash: "1500",
    upi: "0",
  };
  const r = (await book(owner, cmd)) as unknown as { numbers: string[] };
  expect(r.numbers).toHaveLength(2);
  expect((await shopDue(b)).toFixed(2)).toBe("0.00"); // B owed most: paid first
  expect((await shopDue(a)).toFixed(2)).toBe("800.00");
  expect(await due()).toBe("800.00");
  await book(owner, cmd); // same request again: saved once
  expect(await due()).toBe("800.00");
  await expect(
    book(driver, { ...cmd, requestId: randomUUID(), cash: "10" }),
  ).rejects.toMatchObject({ status: 403 });
  // Taking a shop out of the trader moves its due out too.
  await book(owner, { type: "setShopTrader", customerId: a, traderId: null });
  expect(await due()).toBe("0.00");
});

it("BK-21 weekly bill: old balance, the week's receipts and payments, and the balance at the end", async () => {
  const today = businessDate();
  const last = weekOf(today, -1);
  expect(weekOf("2026-11-29")).toEqual({ from: "2026-11-23", to: "2026-11-29" });
  expect(weekOf("2026-11-23", -1)).toEqual({ from: "2026-11-16", to: "2026-11-22" });
  const { id } = await book(owner, {
    type: "createShop",
    name: "Weekly Shop " + randomUUID().slice(0, 4),
    mobile: "9876500031",
    rate: "100",
    openingDue: "200",
    weeklyBill: true,
  });
  const receipt = (date: string, kg: string, cash: string) =>
    book(owner, {
      type: "createReceipt",
      requestId: randomUUID(),
      customerId: id,
      kg,
      rate: "100",
      cash,
      upi: "0",
      birds: 4,
      date,
      paperSigned: true,
    });
  await receipt(last.from, "10", "300");
  await receipt(today, "5", "0"); // this week: not on last week's bill
  await book(owner, {
    type: "collectDue",
    requestId: randomUUID(),
    customerId: id,
    date: last.to,
    cash: "400",
    upi: "0",
  });
  const b = await partyBill([id], last.from, last.to);
  expect(b.previous).toBe("200.00");
  expect(b.lines).toHaveLength(1);
  expect(b.lines[0]).toMatchObject({ kg: "10.000", amount: "1000.00", birds: 4 });
  expect(b.charged).toBe("1000.00");
  expect(b.received).toBe("700.00");
  expect(b.total).toBe("500.00");
  expect(b.payments.map((p) => p.amount).sort()).toEqual(["300.00", "400.00"]);
  // Next week starts from where this bill ended.
  const next = await partyBill([id], weekOf(today).from, weekOf(today).to);
  expect(next.previous).toBe("500.00");
  expect(next.total).toBe((await shopDue(id)).toFixed(2));
  const listed = (await weeklyParties(last.from, last.to)).find(
    (p) => p.id === id,
  );
  expect(listed).toMatchObject({ kind: "shop", week: "1000.00", due: "500.00" });
});

it("BK-22 Ask AI gets the same profit as the Profit page (after purchases, expenses and salary)", async () => {
  const today = businessDate();
  const page = await profitForMonth(today.slice(0, 7), today);
  const r = await runTool(owner, "get_delivery_book", { preset: "today" });
  const p = (
    r.data as {
      profit: {
        monthSoFar: { profit: string; salary: string };
        periodProfitBeforeSalary: string;
      };
    }
  ).profit;
  expect(p.monthSoFar.profit).toBe(page.profit);
  expect(p.monthSoFar.salary).toBe(page.salaries);
  expect(Number.isFinite(Number(p.periodProfitBeforeSalary))).toBe(true);
});

it("BK-RATE shop can be added without a rate; the rate is entered on the receipt", async () => {
  const r = await book(owner, {
    type: "createShop",
    name: "No Rate Shop " + randomUUID().slice(0, 6),
    mobile: "9876500001",
    whatsappConsent: false,
  });
  const [shop] = await listShops({ id: r.id });
  expect(shop.rate).toBeNull();
  const receipt = await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: r.id,
    kg: "10",
    rate: "170",
    cash: "1700",
    upi: "0",
    signature: sig,
    signedBy: "Shop owner",
  });
  expect(receipt.number).toMatch(/^R\d{5,}$/);
});

it("BK-DEL deleting a shop hides it but keeps its dues", async () => {
  const r = await book(owner, {
    type: "createShop",
    name: "Delete Me " + randomUUID().slice(0, 6),
    mobile: "9876500002",
    rate: "150",
    openingDue: "200",
  });
  const [s] = await listShops({ id: r.id });
  await book(owner, {
    type: "updateShop",
    id: r.id,
    name: s.name,
    mobile: s.mobile,
    whatsapp: "",
    address: s.address,
    openingDue: "200.00",
    active: false,
    whatsappConsent: false,
  });
  expect((await listShops({ id: r.id }))[0].active).toBe(false);
  expect((await listShops({ activeOnly: true })).some((x) => x.id === r.id)).toBe(false);
  expect((await shopDue(r.id)).toFixed(2)).toBe("200.00");
});

it("BK-RATE2 owner changes a saved receipt's rate; balance follows, old one kept as deleted", async () => {
  const s = await book(owner, {
    type: "createShop",
    name: "Rate Change " + randomUUID().slice(0, 6),
    mobile: "9876500003",
  });
  const r = await book(owner, {
    type: "createReceipt",
    requestId: randomUUID(),
    customerId: s.id,
    kg: "10",
    rate: "170",
    cash: "1000",
    upi: "0",
  });
  expect((await shopDue(s.id)).toFixed(2)).toBe("700.00");
  const requestId = randomUUID();
  const n = await book(owner, { type: "changeReceiptRate", id: r.id, requestId, rate: "180" });
  expect(n.number).not.toBe(r.number);
  expect(n.amount).toBe("1800.00");
  expect((await shopDue(s.id)).toFixed(2)).toBe("800.00");
  // Repeating the same request does nothing more.
  const again = await book(owner, { type: "changeReceiptRate", id: r.id, requestId, rate: "180" });
  expect(again.id).toBe(n.id);
  // The old receipt is kept, marked deleted with the reason.
  const old = await db.deliveryReceipt.findUnique({ where: { id: r.id } });
  expect(old?.cancelledAt).not.toBeNull();
  expect(old?.cancelReason).toContain(n.number);
  // Lower than what was already paid is refused.
  await expect(
    book(owner, { type: "changeReceiptRate", id: n.id, requestId: randomUUID(), rate: "90" }),
  ).rejects.toMatchObject({ status: 422 });
  // Drivers cannot change rates.
  await expect(
    book(driver, { type: "changeReceiptRate", id: n.id, requestId: randomUUID(), rate: "175" }),
  ).rejects.toMatchObject({ status: 403 });
});

it("BK-TR trader receipt: a line per drop, received money, balance, hidden account, delete", async () => {
  const t = await book(owner, {
    type: "createTrader",
    name: "Agent " + randomUUID().slice(0, 6),
    mobile: "9876500004",
    weeklyBill: false,
  });
  const requestId = randomUUID();
  const cmd = {
    type: "createTraderReceipt",
    requestId,
    traderId: t.id,
    lines: [
      { deliveredAt: "Raju Chicken, Gate 2", birds: 40, kg: "92.5", rate: "105" },
      { deliveredAt: "Sai Mart", kg: "58", rate: "102" },
    ],
    cash: "1000",
    upi: "500",
    upiRef: "",
  };
  const r = await book(owner, cmd);
  expect(r.batch).toMatch(/^T\d{5,}$/);
  expect(r.total).toBe("15628.50"); // 9712.50 + 5916.00
  // Same request again: nothing new.
  expect((await book(owner, cmd)).batch).toBe(r.batch);
  const v = await traderReceipt(r.batch);
  expect(v?.lines.map((l) => l.deliveredAt)).toEqual(["Raju Chicken, Gate 2", "Sai Mart"]);
  expect(v?.lines[0].birds).toBe(40);
  expect(v?.previous).toBe("0.00");
  expect(v?.received).toBe("1500.00");
  expect(v?.balance).toBe("14128.50");
  // He owes it; his own account is not listed as a shop.
  const [tr] = await listTraders({ id: t.id });
  expect(tr.due).toBe("14128.50");
  expect(tr.shops).toBe(0);
  const account = await traderAccountId(t.id);
  expect((await listShops()).some((s) => s.id === account)).toBe(false);
  // The next receipt shows this balance as previous.
  const r2 = await book(owner, {
    type: "createTraderReceipt",
    requestId: randomUUID(),
    traderId: t.id,
    lines: [{ deliveredAt: "Sai Mart", kg: "10", rate: "100" }],
    cash: "0",
    upi: "0",
    upiRef: "",
  });
  const v2 = await traderReceipt(r2.batch);
  expect(v2?.previous).toBe("14128.50");
  expect(v2?.balance).toBe("15128.50");
  // The trader's dated bill shows where each line was delivered.
  const bill = await partyBill([account!], v!.date, v!.date);
  expect(bill.lines.map((l) => l.shop)).toContain("Raju Chicken, Gate 2");
  // Drivers cannot make or delete trader receipts.
  await expect(
    book(driver, { ...cmd, requestId: randomUUID() }),
  ).rejects.toMatchObject({ status: 403 });
  await expect(
    book(driver, { type: "cancelTraderReceipt", batch: r.batch, reason: "test" }),
  ).rejects.toMatchObject({ status: 403 });
  // Deleting removes its lines and its payment from his balance.
  await book(owner, { type: "cancelTraderReceipt", batch: r.batch, reason: "wrong kg" });
  expect((await listTraders({ id: t.id }))[0].due).toBe("1000.00");
  expect((await listTraderReceipts(t.id)).map((x) => x.batch)).toEqual([r2.batch]);
  expect((await traderReceipt(r.batch))?.deleted?.reason).toBe("wrong kg");
  await expect(
    book(owner, { type: "cancelTraderReceipt", batch: r.batch, reason: "again" }),
  ).rejects.toMatchObject({ status: 409 });
});

it("BK-EDIT owner edits receipts, payments, purchases and trader receipts; old kept as Edited", async () => {
  const s = await book(owner, {
    type: "createShop",
    name: "Edit Shop " + randomUUID().slice(0, 6),
    mobile: "9876500005",
  });
  // Receipt: 10 kg × 100, paid 300 → due 700; edited to 12 kg × 110, paid 500 → due 820.
  const r = await book(owner, {
    type: "createReceipt", requestId: randomUUID(), customerId: s.id,
    kg: "10", rate: "100", cash: "300", upi: "0",
  });
  expect((await shopDue(s.id)).toFixed(2)).toBe("700.00");
  const editReq = randomUUID();
  const edit = { type: "createReceipt", requestId: editReq, replaces: r.id, customerId: s.id, kg: "12", rate: "110", cash: "500", upi: "0" };
  const n = await book(owner, edit);
  expect((await shopDue(s.id)).toFixed(2)).toBe("820.00");
  const old = await db.deliveryReceipt.findUnique({ where: { id: r.id } });
  expect(old?.cancelReason).toBe(`Edited: now ${n.number}`);
  // Sent twice: no second copy, no error.
  expect((await book(owner, edit)).id).toBe(n.id);
  // Editing the already-edited one again is refused.
  await expect(
    book(owner, { ...edit, requestId: randomUUID() }),
  ).rejects.toMatchObject({ status: 409 });
  // Drivers cannot edit.
  await expect(
    book(driver, { ...edit, requestId: randomUUID(), replaces: n.id }),
  ).rejects.toMatchObject({ status: 403 });

  // Payment 820 → edited to 800: due 20. The old 820 counts as given back while editing.
  const p = await book(owner, {
    type: "collectDue", requestId: randomUUID(), customerId: s.id, cash: "820", upi: "0",
  });
  expect((await shopDue(s.id)).toFixed(2)).toBe("0.00");
  await book(owner, {
    type: "collectDue", requestId: randomUUID(), replaces: p.id, customerId: s.id, cash: "800", upi: "0",
  });
  expect((await shopDue(s.id)).toFixed(2)).toBe("20.00");

  // Purchase edit.
  const b = await book(owner, {
    type: "createPurchase", requestId: randomUUID(), supplier: "Edit Farm", kg: "100", rate: "90", cash: "0", upi: "0",
  });
  const b2 = await book(owner, {
    type: "createPurchase", requestId: randomUUID(), replaces: b.id, supplier: "Edit Farm", kg: "105", rate: "90", cash: "0", upi: "0",
  });
  const ps = await listPurchases({ limit: 1000 });
  expect(ps.find((x) => x.id === b.id)?.cancelledAt).not.toBeNull();
  expect(ps.find((x) => x.id === b2.id)?.kg).toBe("105");

  // Trader receipt edit keeps its bill number; the next bill's previous follows.
  const t = await book(owner, {
    type: "createTrader", name: "Edit Agent " + randomUUID().slice(0, 6), mobile: "9876500006", weeklyBill: false,
  });
  const tr = (lines: unknown[], extra: Record<string, unknown> = {}) =>
    book(owner, {
      type: "createTraderReceipt", requestId: randomUUID(), traderId: t.id,
      lines, cash: "0", upi: "0", upiRef: "", ...extra,
    });
  const t1 = await tr([{ deliveredAt: "A", kg: "10", rate: "100" }]);
  const t2 = await tr([{ deliveredAt: "B", kg: "5", rate: "100" }]);
  expect((await traderReceipt(t2.batch))?.previous).toBe("1000.00");
  const t1b = await tr([{ deliveredAt: "A", kg: "12", rate: "100" }], { replacesBatch: t1.batch, cash: "200" });
  expect(t1b.batch).toBe(t1.batch);
  const v1 = await traderReceipt(t1.batch);
  expect(v1?.lines.map((l) => l.kg)).toEqual(["12.000"]);
  expect(v1?.received).toBe("200.00");
  expect(v1?.balance).toBe("1000.00");
  // T2 came after T1, so it still sees T1 (now 1200 − 200 received).
  expect((await traderReceipt(t2.batch))?.previous).toBe("1000.00");
  expect((await listTraders({ id: t.id }))[0].due).toBe("1500.00");
  expect((await listTraderReceipts(t.id)).map((x) => x.batch)).toEqual([t2.batch, t1.batch]);
});

it("BK-TRDUE trader old due on create and edit; his payments can be edited", async () => {
  const t = await book(owner, {
    type: "createTrader", name: "Old Due Agent " + randomUUID().slice(0, 6),
    mobile: "9876500007", weeklyBill: false, openingDue: "5000",
  });
  let [tr] = await listTraders({ id: t.id });
  expect(tr.openingDue).toBe("5000.00");
  expect(tr.due).toBe("5000.00");
  // Changed later on the trader's details.
  await book(owner, {
    type: "updateTrader", id: t.id, name: tr.name, mobile: tr.mobile, whatsapp: "",
    weeklyBill: false, active: true, openingDue: "6000",
  });
  [tr] = await listTraders({ id: t.id });
  expect(tr.due).toBe("6000.00");
  // A new trader receipt shows it as previous balance.
  const r = await book(owner, {
    type: "createTraderReceipt", requestId: randomUUID(), traderId: t.id,
    lines: [{ deliveredAt: "X", kg: "10", rate: "100" }], cash: "0", upi: "0", upiRef: "",
  });
  expect((await traderReceipt(r.batch))?.previous).toBe("6000.00");
  // Payment 2000, then edited to 2500.
  await book(owner, { type: "collectTrader", requestId: randomUUID(), traderId: t.id, cash: "2000", upi: "0" });
  expect((await listTraders({ id: t.id }))[0].due).toBe("5000.00");
  const [p] = await listTraderPayments(t.id);
  await book(owner, {
    type: "collectDue", requestId: randomUUID(), replaces: p.id, customerId: p.customerId,
    cash: "2500", upi: "0",
  });
  expect((await listTraders({ id: t.id }))[0].due).toBe("4500.00");
  expect((await listTraderPayments(t.id)).map((x) => x.cash)).toEqual(["2500.00"]);
  // A trader without old due gets no account until needed; shops list never shows accounts.
  expect((await listShops()).some((s) => s.traderId === t.id)).toBe(false);
});

it("BK-WEEK weekly statement for all parties includes trader receipts, old due and payments", async () => {
  const t = await book(owner, {
    type: "createTrader", name: "Week Agent " + randomUUID().slice(0, 6),
    mobile: "9876500008", weeklyBill: false, openingDue: "1000",
  });
  await book(owner, {
    type: "createTraderReceipt", requestId: randomUUID(), traderId: t.id,
    lines: [{ deliveredAt: "Y", kg: "10", rate: "100" }], cash: "300", upi: "0", upiRef: "",
  });
  const wk = weekOf(businessDate());
  // Not a weekly payer: only on "all parties".
  expect((await weeklyParties(wk.from, wk.to)).some((p) => p.id === t.id)).toBe(false);
  const row = (await weeklyParties(wk.from, wk.to, undefined, { all: true })).find((p) => p.id === t.id);
  expect(row).toMatchObject({ kind: "trader", week: "1000.00", paid: "300.00", due: "1700.00" });
});

it("BK-ADV extra money is kept as advance and comes off the next bill (shops and traders)", async () => {
  const s = await book(owner, {
    type: "createShop", name: "Advance Shop " + randomUUID().slice(0, 6),
    mobile: "9876500009", openingDue: "14490",
  });
  const p = await book(owner, {
    type: "collectDue", requestId: randomUUID(), customerId: s.id, cash: "14500", upi: "0",
  });
  expect(p.due).toBe("-10.00");
  expect((await shopDue(s.id)).toFixed(2)).toBe("-10.00");
  await book(owner, {
    type: "createReceipt", requestId: randomUUID(), customerId: s.id,
    kg: "10", rate: "100", cash: "0", upi: "0",
  });
  expect((await shopDue(s.id)).toFixed(2)).toBe("990.00");
  // Trader pays 50 more than he owes: the extra sits on his own account.
  const t = await book(owner, {
    type: "createTrader", name: "Advance Agent " + randomUUID().slice(0, 6),
    mobile: "9876500010", weeklyBill: false, openingDue: "1000",
  });
  await book(owner, { type: "collectTrader", requestId: randomUUID(), traderId: t.id, cash: "1050", upi: "0" });
  expect((await listTraders({ id: t.id }))[0].due).toBe("-50.00");
  const r = await book(owner, {
    type: "createTraderReceipt", requestId: randomUUID(), traderId: t.id,
    lines: [{ deliveredAt: "Z", kg: "1", rate: "100" }], cash: "0", upi: "0", upiRef: "",
  });
  const v = await traderReceipt(r.batch);
  expect(v?.previous).toBe("-50.00");
  expect(v?.balance).toBe("50.00");
});
