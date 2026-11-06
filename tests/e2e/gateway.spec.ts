import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture } from "../helpers/historical";
import { sign } from "../../src/lib/integrations/payments/provider";
import { acceptConfirmations } from "../helpers/ui";

// Mock provider only (PAYMENT_PROVIDER=mock): no real customer payment occurs.
const origin = "http://127.0.0.1:3000";
const evidenceDir = "docs/evidence/phase4";
test.beforeAll(async () => {
  await initFixture();
  await mkdir(evidenceDir, { recursive: true });
});
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});
test.afterAll(() => db.$disconnect());
const dialogs = new WeakSet<Page>();
async function login(page: Page, role: string) {
  // One confirmation handler per page; per-submit handlers race (see C3-DEF01).
  if (!dialogs.has(page)) {
    await acceptConfirmations(page);
    dialogs.add(page);
  }
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(role + "@skchicken.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function submit(page: Page, button: ReturnType<Page["getByRole"]>) {
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/integrations/payments/commands") &&
      r.request().method() === "POST",
  );
  await button.click();
  const r = await response;
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function webhook(
  event: string,
  payload: Record<string, unknown>,
  secret = process.env.RAZORPAY_WEBHOOK_SECRET!,
) {
  const raw = JSON.stringify({
    entity: "event",
    event,
    payload,
    created_at: Math.floor(Date.now() / 1000),
  });
  return fetch(origin + "/api/webhooks/razorpay", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-razorpay-signature": sign(raw, secret),
      "x-razorpay-event-id": "evt_" + randomUUID().replaceAll("-", ""),
    },
    body: raw,
  });
}

test("GW-UI-01 accountant link, verified webhook capture, transaction history and settlement", async ({
  page,
}, info) => {
  const f = await sample();
  await f.recognise();
  const inv = await f.draft();
  const posted = await fin({ type: "postInvoice", id: inv.id });
  const bank = await fin({
    type: "configureBank",
    label: "Gateway UI bank " + randomUUID().slice(0, 6),
    reference: randomUUID(),
    evidence: "Synthetic browser bank",
  });
  await login(page, "accountant");
  await page.goto("/integrations/overview");
  await expect(
    page.getByText("Mock provider: links and payments are simulated"),
  ).toBeVisible();
  await page.goto("/integrations/payment-links");
  const form = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Create payment link" }) });
  await form
    .getByLabel("Customer", { exact: true })
    .selectOption(f.customer.id);
  await form.getByLabel(/^Invoice/).selectOption(inv.id);
  await form.getByLabel("Amount INR").fill("5000");
  await form
    .getByLabel("Description shown to customer")
    .fill("SK Chicken invoice " + posted.number);
  await form.getByLabel("Settlement bank account").selectOption(bank.id);
  const link = await submit(
    page,
    form.getByRole("button", { name: "Create payment link" }),
  );
  expect(link.status).toBe("CREATED");
  await page
    .getByLabel("Search customer, invoice or reference")
    .fill(link.referenceId);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: "5000.00" }).first(),
  ).toBeVisible();
  await page.screenshot({
    path: `${evidenceDir}/payment-links-${info.project.name}.png`,
    fullPage: true,
  });

  // Browser redirects are never trusted; only a signed webhook posts money.
  const bad = await webhook(
    "payment_link.paid",
    {},
    "not-the-real-secret-value",
  );
  expect(bad.status).toBe(401);
  const payId = "pay_" + randomUUID().replaceAll("-", "").slice(0, 14);
  const ok = await webhook("payment_link.paid", {
    payment_link: { entity: { id: link.providerLinkId, status: "paid" } },
    payment: {
      entity: {
        id: payId,
        amount: 500000,
        currency: "INR",
        status: "captured",
        method: "upi",
        fee: 11800,
        tax: 1800,
        created_at: Math.floor(Date.now() / 1000),
      },
    },
  });
  expect(ok.status).toBe(200);
  await expect
    .poll(
      async () =>
        db.gatewayPayment.count({ where: { providerPaymentId: payId } }),
      { timeout: 15000 },
    )
    .toBe(1);
  const [b] = await db.$queryRaw<
    { open: string }[]
  >`SELECT (total-credited-paid)::text open FROM "InvoiceBalances" WHERE id=${inv.id}`;
  expect(b.open).toBe("14000.00");

  await page.goto("/integrations/transactions");
  const row = page.getByRole("row").filter({ hasText: payId });
  await expect(row).toContainText("VERIFIED");
  await expect(row).toContainText("Pending settlement");
  await page.goto("/integrations/webhook-events");
  await expect(
    page.getByRole("row").filter({ hasText: "payment_link.paid" }).first(),
  ).toBeVisible();

  await page.goto("/integrations/reconciliation");
  await page
    .getByRole("button", { name: "Fetch provider settlements" })
    .click();
  const batch = page.locator("article").filter({ hasText: payId });
  await expect(batch).toBeVisible();
  await batch.getByLabel("Receiving bank account").selectOption(bank.id);
  await batch
    .getByLabel("Bank statement / settlement evidence")
    .fill("Synthetic mock settlement statement");
  await submit(page, batch.getByRole("button", { name: "Post settlement" }));
  await expect
    .poll(
      async () =>
        (
          await db.$queryRaw<
            { settled: boolean }[]
          >`SELECT settled FROM "GatewayPaymentState" WHERE "providerPaymentId"=${payId}`
        )[0]?.settled,
    )
    .toBe(true);
  await page.goto("/integrations/reconciliation");
  await expect(page.getByText("INR 0.00 (reconciled)")).toBeVisible();
  await page.screenshot({
    path: `${evidenceDir}/reconciliation-${info.project.name}.png`,
    fullPage: true,
  });
});

test("GW-UI-02 Sales and Driver cannot open integrations or gateway data", async ({
  page,
}) => {
  for (const role of ["sales", "driver"]) {
    await login(page, role);
    await page.goto("/integrations/overview");
    await expect(page).toHaveURL(/\/forbidden$/);
    expect(
      (await page.request.get("/api/integrations/payments/status")).status(),
    ).toBe(403);
    const r = await page.request.post("/api/integrations/payments/commands", {
      headers: { origin, "content-type": "application/json" },
      data: {
        requestId: randomUUID(),
        command: { type: "retryGatewayEvent", eventId: "x" },
      },
    });
    expect(r.status()).toBe(403);
  }
  expect((await page.request.post("/api/integrations/worker")).status()).toBe(
    401,
  );
});
