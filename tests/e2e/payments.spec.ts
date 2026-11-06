import "dotenv/config";
import { test, expect, type Page, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture, driver } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { acceptConfirmations } from "../helpers/ui";
const origin = "http://127.0.0.1:3000";
test.beforeAll(initFixture);
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});
test.afterAll(() => db.$disconnect());
async function login(page: Page, role: string) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(role + "@skchicken.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function search(page: Page, reference: string) {
  await page.getByLabel("Search payment reference or customer").fill(reference);
  await page
    .getByRole("button", { name: "Search payments", exact: true })
    .click();
}
async function evidence(form: Locator) {
  await form
    .getByLabel("Reason", { exact: true })
    .fill("Synthetic browser custody / allocation");
  await form
    .getByLabel("Evidence reference and findings")
    .fill("Test-only bank statement / actual count reference");
}
async function submit(page: Page, button: Locator) {
  await acceptConfirmations(page);
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/payments/commands") &&
      r.request().method() === "POST",
  );
  await button.click();
  const r = await response;
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function allocate(
  page: Page,
  card: Locator,
  number: string,
  amount: string,
) {
  await card
    .getByText("Allocate verified advance to invoices", { exact: true })
    .click();
  const form = card.locator("form").filter({
    has: page.getByRole("button", { name: "Allocate payment", exact: true }),
  });
  await expect(
    form.getByLabel("Allocate " + number, { exact: true }),
  ).toBeVisible();
  await form.getByLabel("Allocate " + number, { exact: true }).fill(amount);
  await evidence(form);
  await submit(
    page,
    form.getByRole("button", { name: "Allocate payment", exact: true }),
  );
}
test("PAY-UI-01 mixed receipt, denomination counter, independent verification, allocation and PDF", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  const inv = await fin({ type: "postInvoice", id: draft.id });
  const bank = await fin({
    type: "configureBank",
    label: "Browser bank " + randomUUID().slice(0, 6),
    reference: randomUUID(),
    evidence: "Synthetic masked bank configuration",
  });
  const ref = "WEBPAY-" + randomUUID().slice(0, 8);
  await login(page, "driver");
  await page.goto("/payments/collect");
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption(f.customer.id);
  await page.getByLabel("Unique receipt reference").fill(ref);
  await page
    .getByLabel("Collection evidence reference")
    .fill("Browser synthetic customer acknowledgement");
  await page
    .getByLabel("Payment method", { exact: true })
    .selectOption("MIXED");
  await page.getByLabel("Cash amount INR", { exact: true }).fill("10000");
  await page.getByLabel("INR 500 note count", { exact: true }).fill("10");
  await page.getByLabel("INR 200 note count", { exact: true }).fill("25");
  await expect(
    page.getByText("Counted cash: INR 10000.00", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Digital amount INR").fill("5000");
  await page.getByLabel("Destination account").selectOption(bank.id);
  await page.getByLabel("UTR / external reference").fill(ref + "-UTR");
  const posted = await submit(
    page,
    page.getByRole("button", { name: "Record payment", exact: true }),
  );
  await search(page, ref);
  const cashCard = page.locator("article").filter({
    has: page.getByRole("heading", { name: ref + "/1", exact: true }),
  });
  await expect(cashCard.getByText("VERIFIED", { exact: true })).toBeVisible();
  await allocate(page, cashCard, inv.number, "10000");
  const balances = await page.request.get(
    "/api/payments/customer-invoices?id=" + f.customer.id,
  );
  expect((await balances.json())[0].outstanding).toBe("9000");
  await expect(
    page
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: inv.number, exact: true }),
      })
      .filter({ has: page.getByRole("cell", { name: "9000", exact: true }) }),
  ).toBeVisible();
  const pdf = await page.request.get(
    "/api/payments/receipt?id=" + posted.payments[0].id,
  );
  expect(pdf.status()).toBe(200);
  const bytes = await pdf.body();
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await mkdir("docs/evidence/phase3b", { recursive: true });
  if (info.project.name === "desktop")
    await writeFile("docs/evidence/phase3c/payment-receipt.pdf", bytes);
  await page.screenshot({
    path: "docs/evidence/phase3c/collection-" + info.project.name + ".png",
    fullPage: true,
  });
  await login(page, "accountant");
  await page.goto("/payments/digital");
  await search(page, ref);
  let digital = page.locator("article").filter({
    has: page.getByRole("heading", { name: ref + "/2", exact: true }),
  });
  await expect(
    digital.getByText("PENDING_VERIFICATION", { exact: true }),
  ).toBeVisible();
  await digital
    .getByText("Independently verify or reject", { exact: true })
    .click();
  const form = digital.locator("form").filter({
    has: page.getByRole("button", { name: "Save verification", exact: true }),
  });
  await form.getByLabel("Verification decision").selectOption("VERIFIED");
  await evidence(form);
  await submit(
    page,
    form.getByRole("button", { name: "Save verification", exact: true }),
  );
  await expect(digital.getByText("VERIFIED", { exact: true })).toBeVisible();
  digital = page.locator("article").filter({
    has: page.getByRole("heading", { name: ref + "/2", exact: true }),
  });
  await allocate(page, digital, inv.number, "5000");
  await page.goto("/finance/invoices?id=" + inv.id);
  await expect(page.getByText(/Outstanding 4000.00/)).toBeVisible();
});
test("PAY-UI-02 driver handover and accountant physical-count interface preserve custody", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const f = await sample();
  await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: businessDate(),
      evidence: "Browser handover funding",
      legs: [
        {
          method: "CASH",
          amount: "1000",
          denominations: [{ value: "500", count: 2 }],
        },
      ],
    },
    driver,
  );
  await login(page, "driver");
  const custody = await (
    await page.request.get("/api/payments/custody")
  ).json();
  const amount = custody[0].available;
  expect(Number(amount) % 500).toBe(0);
  const accountant = await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    }),
    ref = "WEBHAND-" + randomUUID().slice(0, 8);
  await page.goto("/payments/handover");
  const form = page.locator("form").filter({
    has: page.getByRole("button", { name: "Submit handover", exact: true }),
  });
  await form.getByLabel("Receiving accountant").selectOption(accountant.id);
  await form.getByLabel("Declared cash INR").fill(amount);
  await form.getByLabel("Unique transfer reference").fill(ref);
  await form
    .getByLabel("INR 500 note count", { exact: true })
    .fill(String(Number(amount) / 500));
  await evidence(form);
  const t = await submit(
    page,
    form.getByRole("button", { name: "Submit handover", exact: true }),
  );
  const denied = await page.request.post("/api/payments/commands", {
    headers: { Origin: origin },
    data: {
      requestId: randomUUID(),
      command: {
        type: "reviewCashTransfer",
        id: t.id,
        expectedSequence: 0,
        decision: "COUNT",
        counted: amount,
        denominations: [{ value: "500", count: Number(amount) / 500 }],
        date: businessDate(),
        reason: "Self count forbidden",
        evidence: "Browser synthetic self approval",
      },
    },
  });
  expect(denied.status()).toBe(403);
  await login(page, "accountant");
  await page.goto("/payments/verification");
  await search(page, ref);
  const card = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: new RegExp(ref) }) });
  await card.getByText("Count received cash", { exact: true }).click();
  const count = card.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record independent count",
      exact: true,
    }),
  });
  await count.getByLabel("Actual received amount INR").fill(amount);
  await count
    .getByLabel("INR 500 note count", { exact: true })
    .fill(String(Number(amount) / 500));
  await evidence(count);
  await submit(
    page,
    count.getByRole("button", {
      name: "Record independent count",
      exact: true,
    }),
  );
  await expect(card.getByText("VERIFIED", { exact: true })).toBeVisible();
  await page.screenshot({
    path: "docs/evidence/phase3c/handover-" + info.project.name + ".png",
    fullPage: true,
  });
});
test("PAY-UI-03 all financial screens load; direct APIs enforce privacy, role and origin", async ({
  page,
}) => {
  test.setTimeout(120000);
  await login(page, "owner");
  for (const section of [
    "collect",
    "history",
    "allocations",
    "cash-count",
    "driver",
    "handover",
    "verification",
    "discrepancies",
    "advances",
    "digital",
    "custody",
    "deposits",
    "reconciliation",
    "settings",
  ]) {
    await page.goto("/payments/" + section);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  }
  const data = {
    requestId: randomUUID(),
    command: {
      type: "configureBank",
      label: "Forbidden",
      reference: randomUUID(),
      evidence: "Unauthorised config",
    },
  };
  expect(
    (
      await page.request.post("/api/payments/commands", {
        headers: { Origin: "https://untrusted.example" },
        data,
      })
    ).status(),
  ).toBe(403);
  await login(page, "driver");
  expect(
    (await page.request.get("/api/payments/reconciliation")).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post("/api/payments/commands", {
        headers: { Origin: origin },
        data,
      })
    ).status(),
  ).toBe(403);
  const own = await (await page.request.get("/api/payments/custody")).json();
  expect(own).toHaveLength(1);
  expect(own[0].id).toBe(driver);
  const records = await (
    await page.request.get("/api/payments/payments")
  ).json();
  expect(
    records.every((p: { collectorId: string }) => p.collectorId === driver),
  ).toBe(true);
  await page.goto("/payments/reconciliation");
  await expect(page).toHaveURL(/\/forbidden$/);
  await login(page, "sales");
  expect(
    (await page.request.get("/api/payments/reconciliation")).status(),
  ).toBe(403);
  expect(
    (await page.request.get("/api/payments/payments?id=unknown")).status(),
  ).toBe(200);
  await page.context().clearCookies();
  expect((await page.request.get("/api/payments/custody")).status()).toBe(401);
  expect(
    (await page.request.get("/api/payments/receipt?id=unknown")).status(),
  ).toBe(401);
});

test("PAY-UI-04 Owner discrepancy approval and independent bank deposit verification", async ({
  page,
}) => {
  test.setTimeout(120000);
  const f = await sample();
  await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: businessDate(),
      evidence: "Synthetic discrepancy funding",
      legs: [
        {
          method: "CASH",
          amount: "1000",
          denominations: [{ value: "500", count: 2 }],
        },
      ],
    },
    driver,
  );
  const bank = await fin({
    type: "configureBank",
    label: "Deposit browser bank",
    reference: randomUUID(),
    evidence: "Synthetic destination",
  });
  const acct = await db.user.findUniqueOrThrow({
    where: { email: "accountant@skchicken.local" },
  });
  await login(page, "driver");
  const balance = (
    await (await page.request.get("/api/payments/custody")).json()
  )[0].available;
  const counted = String(Number(balance) - 500),
    ref = "WEBVAR-" + randomUUID().slice(0, 8);
  expect(Number(balance)).toBeGreaterThanOrEqual(1000);
  const t = await fin(
    {
      type: "submitCashTransfer",
      kind: "HANDOVER",
      toId: acct.id,
      declared: balance,
      denominations: [{ value: "500", count: Number(balance) / 500 }],
      date: businessDate(),
      reference: ref,
      reason: "Synthetic cash handover",
      evidence: "Synthetic expected cash",
    },
    driver,
  );
  await login(page, "accountant");
  await page.goto("/payments/verification");
  await search(page, ref);
  let card = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: new RegExp(ref) }) });
  await card.getByText("Count received cash", { exact: true }).click();
  const form = card.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record independent count",
      exact: true,
    }),
  });
  await form.getByLabel("Actual received amount INR").fill(counted);
  await form
    .getByLabel("INR 500 note count", { exact: true })
    .fill(String(Number(counted) / 500));
  await evidence(form);
  await expect(
    form.getByText("Declared: INR " + counted, { exact: false }),
  ).toBeVisible();
  await submit(
    page,
    form.getByRole("button", { name: "Record independent count", exact: true }),
  );
  await expect(card.getByText("DISCREPANCY", { exact: true })).toBeVisible();
  await login(page, "owner");
  await page.goto("/payments/discrepancies");
  await search(page, ref);
  card = page
    .locator("article")
    .filter({ has: page.getByRole("heading", { name: new RegExp(ref) }) });
  const approval = card.locator("form").filter({
    has: page.getByRole("button", {
      name: "Approve cash discrepancy",
      exact: true,
    }),
  });
  await evidence(approval);
  await submit(
    page,
    approval.getByRole("button", {
      name: "Approve cash discrepancy",
      exact: true,
    }),
  );
  expect(
    (
      await db.cashReview.findFirstOrThrow({
        where: { transferId: t.id, status: "VERIFIED" },
      })
    ).decision,
  ).toBe("APPROVE");
  await login(page, "accountant");
  await page.goto("/payments/deposits");
  const deposit = page.locator("form").filter({
    has: page.getByRole("button", {
      name: "Submit bank deposit",
      exact: true,
    }),
  });
  const depositRef = "WEBDEP-" + randomUUID().slice(0, 8);
  await deposit.getByLabel("Destination bank").selectOption(bank.id);
  await deposit.getByLabel("Declared cash INR").fill("500");
  await deposit.getByLabel("Unique transfer reference").fill(depositRef);
  await deposit.getByLabel("INR 500 note count", { exact: true }).fill("1");
  await evidence(deposit);
  const posted = await submit(
    page,
    deposit.getByRole("button", { name: "Submit bank deposit", exact: true }),
  );
  await login(page, "owner");
  await page.goto("/payments/deposits");
  await search(page, depositRef);
  const d = page.locator("article").filter({
    has: page.getByRole("heading", { name: new RegExp(depositRef) }),
  });
  await d.getByText("Confirm external bank credit", { exact: true }).click();
  const verify = d.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record independent count",
      exact: true,
    }),
  });
  await verify.getByLabel("Actual received amount INR").fill("500");
  await evidence(verify);
  await submit(
    page,
    verify.getByRole("button", {
      name: "Record independent count",
      exact: true,
    }),
  );
  await expect(d.getByText("VERIFIED", { exact: true })).toBeVisible();
  expect(
    await db.cashReview.count({
      where: { transferId: posted.id, status: "VERIFIED" },
    }),
  ).toBe(1);
  const bankLines = await db.journalLine.aggregate({
    where: { bankAccountId: bank.id },
    _sum: { debit: true, credit: true },
  });
  expect(bankLines._sum.debit!.minus(bankLines._sum.credit!).toFixed(2)).toBe(
    "500.00",
  );
});
