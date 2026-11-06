import "dotenv/config";
import { test, expect, type Page, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { db } from "../../src/lib/db";
import { fin, sample } from "../helpers/finance";
import { initFixture } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { reportNames } from "../../src/lib/reporting/names";
import { acceptConfirmations } from "../helpers/ui";
test.beforeAll(initFixture);
test.beforeEach(async ({ page }) => {
  await db.rateLimit.deleteMany();
  await acceptConfirmations(page);
});
test.afterAll(() => db.$disconnect());
const origin = "http://127.0.0.1:3000";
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
async function send(page: Page, form: Locator, button: string) {
  const result = page.waitForResponse(
    (r) =>
      r.url().includes("/api/") &&
      r.url().endsWith("/commands") &&
      r.request().method() === "POST",
  );
  await form.getByRole("button", { name: button, exact: true }).click();
  const r = await result;
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function reasons(form: Locator) {
  await form
    .getByLabel("Reason", { exact: true })
    .fill("Synthetic authorised browser transaction");
  await form
    .getByLabel("Evidence reference and findings")
    .fill("Synthetic receipt / count / bank statement");
}
async function findExpense(page: Page, reference: string) {
  await page.getByLabel("Search expenses").fill(reference);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  return page.locator("article").filter({
    has: page.getByRole("heading", { name: reference, exact: true }),
  });
}
test("C3-UI-01 Driver expense, receipt permissions, Owner approval, posting and reimbursement", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const ref = "WEBEXP-" + randomUUID().slice(0, 8);
  await login(page, "driver");
  await page.goto("/expenses/create");
  const form = page.locator("form").filter({
    has: page.getByRole("button", {
      name: "Create expense draft",
      exact: true,
    }),
  });
  await form.getByLabel("Unique expense reference").fill(ref);
  await form
    .getByLabel("Expense category", { exact: true })
    .selectOption("expense-category-1");
  await form
    .getByLabel("Description", { exact: true })
    .fill("Synthetic personal fuel");
  await form.getByLabel("Expense INR", { exact: true }).fill("2000");
  await form
    .getByLabel("Receipt evidence reference")
    .fill("Synthetic browser receipt");
  const saved = await send(page, form, "Create expense draft");
  let card = await findExpense(page, ref);
  await card
    .locator("input[type=file]")
    .setInputFiles("docs/evidence/phase3b/payment-receipt.pdf");
  await send(
    page,
    card.locator("form").filter({
      has: page.getByRole("button", { name: "Attach receipt", exact: true }),
    }),
    "Attach receipt",
  );
  await expect(
    card.getByRole("link", { name: /Download payment-receipt/ }),
  ).toBeVisible();
  const attachment = await db.expenseAttachment.findFirstOrThrow({
    where: { expenseId: saved.id },
  });
  expect(
    (
      await page.request.get("/api/expenses/evidence?id=" + attachment.id)
    ).status(),
  ).toBe(200);
  const submit = card.locator("form").filter({
    has: page.getByRole("button", { name: "SUBMITTED", exact: true }),
  });
  await reasons(submit);
  await send(page, submit, "SUBMITTED");
  expect(
    (
      await page.request.post("/api/expenses/commands", {
        headers: { Origin: origin },
        data: {
          requestId: randomUUID(),
          command: {
            type: "expenseAction",
            id: saved.id,
            expectedSequence: 1,
            action: "APPROVED",
            reason: "Forbidden self approval",
            evidence: "Synthetic self approval",
          },
        },
      })
    ).status(),
  ).toBe(403);
  await login(page, "sales");
  expect(
    (
      await page.request.get("/api/expenses/evidence?id=" + attachment.id)
    ).status(),
  ).toBe(403);
  await login(page, "owner");
  await page.goto("/expenses/approvals");
  card = await findExpense(page, ref);
  const approval = card.locator("form").filter({
    has: page.getByRole("button", { name: "APPROVED", exact: true }),
  });
  await reasons(approval);
  await send(page, approval, "APPROVED");
  const post = card
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "POSTED", exact: true }) });
  await reasons(post);
  await send(page, post, "POSTED");
  await expect(card.getByText("POSTED", { exact: true })).toBeVisible();
  await login(page, "accountant");
  await page.goto("/expenses/reimbursements");
  card = await findExpense(page, ref);
  await card.getByText("Pay employee reimbursement", { exact: true }).click();
  const payout = card.locator("form").filter({
    has: page.getByRole("button", {
      name: "Record reimbursement",
      exact: true,
    }),
  });
  await payout
    .getByLabel("Payout source", { exact: true })
    .selectOption("BANK");
  await expect(payout.getByLabel("Bank payer", { exact: true })).toBeVisible();
  await payout
    .getByLabel("Payout source", { exact: true })
    .selectOption("CASH");
  await expect(payout.getByLabel("Bank payer", { exact: true })).toHaveCount(0);
  await payout.getByLabel("Reimburse INR").fill("2000");
  await payout.getByLabel("Unique payout reference").fill(randomUUID());
  await payout.getByLabel("INR 100 note count", { exact: true }).fill("20");
  await reasons(payout);
  const f = await sample(),
    acct = await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    });
  await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: businessDate(),
      evidence: "Synthetic payout funding",
      legs: [
        {
          method: "CASH",
          amount: "2500",
          denominations: [{ value: "500", count: 5 }],
        },
      ],
    },
    acct.id,
  );
  await send(page, payout, "Record reimbursement");
  expect(
    await db.employeeReimbursement.count({ where: { expenseId: saved.id } }),
  ).toBe(1);
  await mkdir("docs/evidence/phase3c", { recursive: true });
  await page.screenshot({
    path: "docs/evidence/phase3c/expense-" + info.project.name + ".png",
    fullPage: true,
  });
});
test("C3-UI-02 closing forms retain independent counts, acknowledged snapshot and controlled reopening", async ({
  page,
}) => {
  test.setTimeout(180000);
  const n = await db.closingSession.count(),
    d = new Date("2020-01-01T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n * 3 + 3);
  const date = d.toISOString().slice(0, 10);
  await login(page, "owner");
  await page.goto("/closing");
  await page.getByLabel("Business date (Asia/Kolkata)").fill(date);
  const opened = await send(
    page,
    page.locator("form").filter({
      has: page.getByRole("button", { name: "Open day review", exact: true }),
    }),
    "Open day review",
  );
  expect(opened.date).toBe(date);
  await expect(page.getByLabel("Business date (Asia/Kolkata)")).toHaveValue(
    date,
  );
  const response = await page.request.get("/api/closing/day?date=" + date);
  expect(response.ok()).toBe(true);
  const data = await response.json();
  for (const c of data.snapshot.cash) {
    const section = page.locator('[data-custodian-id="' + c.custodianId + '"]');
    const form = section.locator("form").filter({
      has: page.getByRole("button", {
        name: "Save independent count",
        exact: true,
      }),
    });
    await form.getByLabel("Physical cash INR").fill(String(c.expected));
    await form
      .getByLabel("Independent count evidence")
      .fill("Synthetic independently counted fixture");
    await form
      .getByLabel("INR 100 note count", { exact: true })
      .fill(String(Number(c.expected) / 100));
    await send(page, form, "Save independent count");
  }
  let decision = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "REVIEW", exact: true }) });
  await reasons(decision);
  await send(page, decision, "REVIEW");
  decision = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "CLOSED", exact: true }) });
  await reasons(decision);
  await decision
    .getByLabel("I reviewed and acknowledge all reported warnings")
    .check();
  await send(page, decision, "CLOSED");
  await expect(page.getByText("Status: CLOSED", { exact: true })).toBeVisible();
  decision = page.locator("form").filter({
    has: page.getByRole("button", { name: "REOPENED", exact: true }),
  });
  await reasons(decision);
  await send(page, decision, "REOPENED");
  await expect(
    page.getByText("Status: REOPENED", { exact: true }),
  ).toBeVisible();
  await login(page, "driver");
  expect(
    (await page.request.get("/api/closing/day?date=" + date)).status(),
  ).toBe(403);
  await page.goto("/closing");
  await expect(page).toHaveURL(/\/forbidden$/);
});
test("C3-UI-03 reports, PDF/CSV totals and financial role privacy", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  await login(page, "owner");
  await page.goto("/reports");
  for (const name of reportNames.filter((n) => n !== "dashboard")) {
    const request = page.waitForResponse(
      (r) =>
        r.url().includes("/api/reports?") &&
        new URL(r.url()).searchParams.get("report") === name,
    );
    await page.getByLabel("Report", { exact: true }).selectOption(name);
    const result = await request;
    expect(result.ok(), name + " " + (await result.text())).toBe(true);
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  }
  const json = await (
    await page.request.get("/api/reports?report=operating-profit")
  ).json();
  const csv = await page.request.get(
    "/api/reports?report=operating-profit&format=csv",
  );
  expect(csv.ok()).toBe(true);
  expect(await csv.text()).toContain(json.summary.operatingProfit);
  const pdf = await page.request.get(
    "/api/reports?report=operating-profit&format=pdf",
  );
  expect(pdf.status()).toBe(200);
  const bytes = await pdf.body();
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  if (info.project.name === "desktop")
    await writeFile("docs/evidence/phase3c/operating-profit.pdf", bytes);
  await page
    .getByLabel("Report", { exact: true })
    .selectOption("operating-profit");
  await expect(
    page.getByText(
      "Operating profit is provisional; it is not final net profit.",
    ),
  ).toBeVisible();
  await page.screenshot({
    path: "docs/evidence/phase3c/reports-" + info.project.name + ".png",
    fullPage: true,
  });
  await login(page, "driver");
  await page.goto("/reports");
  await expect(
    page.getByRole("heading", { name: "Your cash and reimbursements" }),
  ).toBeVisible();
  expect(
    (
      await page.request.get("/api/reports?report=operating-profit&format=csv")
    ).status(),
  ).toBe(403);
  await page.context().clearCookies();
  expect(
    (await page.request.get("/api/reports?report=sales&format=pdf")).status(),
  ).toBe(401);
});
