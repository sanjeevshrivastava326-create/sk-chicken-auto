import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { db } from "../../src/lib/db";
import {
  initFixture,
  fixture,
  outcome,
  run,
  driver,
} from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { acceptConfirmations } from "../helpers/ui";
const origin = "http://127.0.0.1:3000";
test.beforeAll(initFixture);
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});
test.afterAll(() => db.$disconnect());
async function login(page: Page, role = "owner") {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(role + "@skchicken.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}
async function command(page: Page, command: Record<string, unknown>) {
  const r = await page.request.post("/api/finance/commands", {
    headers: { Origin: origin },
    data: { requestId: randomUUID(), command },
  });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as { id: string; journalId: string };
}
test("FIN-UI-01 recognise stock, create preview, post invoice, PDF and statement via real screens", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const f = await fixture();
  const product = await db.product.findUniqueOrThrow({
    where: { id: f.product.id },
  });
  await run({
    type: "saveProduct",
    id: product.id,
    version: product.version,
    code: product.code,
    name: product.name,
    description: "Browser billing",
    unit: "PIECE",
    sellingRate: "38",
    purchaseRate: "5",
    active: true,
    reason: "Synthetic rate",
  });
  await f.receive("500");
  const load = await f.load("500");
  await run(outcome(load.loadId, "500"), driver);
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: product.id },
  });
  await login(page);
  const profile = await command(page, {
    type: "configureBilling",
    name: "SK Chicken BROWSER TEST",
    address: "Test billing address only",
    stateCode: "29",
    registered: false,
    prefix: "BWT",
    evidence: "Synthetic billing configuration",
  });
  const tax = await command(page, {
    type: "configureTax",
    productId: product.id,
    mode: "UNREGISTERED",
    hsn: "",
    cgst: "0",
    sgst: "0",
    igst: "0",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: businessDate(),
    validTo: businessDate(),
    evidence: "Synthetic no-tax fixture",
  });
  await page.goto("/finance/inventory-recognition");
  const panel = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: new RegExp(lot.reference) }),
  });
  await panel
    .getByLabel("Reason", { exact: true })
    .fill("Verified synthetic supplier receipt");
  await panel
    .getByLabel("Evidence reference and findings")
    .fill("Test receipt reference 500");
  await acceptConfirmations(page);
  await panel
    .getByRole("button", { name: "Recognise source inventory" })
    .click();
  await expect(panel.getByText(/Recognised/, { exact: false })).toBeVisible();
  await page.goto("/finance/invoices");
  await page.getByText("Create invoice draft", { exact: true }).click();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption(f.customer.id);
  await page.getByLabel("Approved seller profile").selectOption(profile.id);
  await page.getByLabel("Place of supply state code").fill("29");
  await page
    .getByLabel("Billing reference / reason")
    .fill("Browser test 500 pieces at INR38");
  await page.locator("input[type=checkbox]").first().check();
  await page.getByLabel("Invoice quantity").fill("500");
  await page.getByLabel("Approved tax rule").selectOption(tax.id);
  const saved = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/finance/commands") &&
      r.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Save draft for preview" }).click();
  const draft = await (await saved).json();
  expect(draft.id).toBeTruthy();
  await page.goto("/finance/invoices?id=" + draft.id);
  await expect(
    page.getByText("Total INR 19000.00", { exact: true }),
  ).toBeVisible();
  await acceptConfirmations(page);
  await page.getByRole("button", { name: "Post invoice", exact: true }).click();
  await expect(page.getByText("OUTSTANDING", { exact: true })).toBeVisible();
  const pdf = await page.request.get("/api/finance/document?id=" + draft.id);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toContain("application/pdf");
  const bytes = await pdf.body();
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  await mkdir("docs/evidence/phase3", { recursive: true });
  if (info.project.name === "desktop")
    await writeFile("docs/evidence/phase3c/invoice-sample.pdf", bytes);
  await page.screenshot({
    path: "docs/evidence/phase3c/invoice-" + info.project.name + ".png",
    fullPage: true,
  });
  await page.goto("/finance/customer-ledger?id=" + f.customer.id);
  await expect(page.getByText(/Closing: INR 19000.00/)).toBeVisible();
  const csv = await page.request.get(
    "/api/finance/export?resource=customer-ledger&id=" + f.customer.id,
  );
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("19000");
});
test("FIN-UI-02 financial screens and permission boundaries", async ({
  page,
}) => {
  test.setTimeout(90000);
  await login(page, "accountant");
  for (const section of [
    "invoices",
    "customer-ledger",
    "supplier-ledger",
    "inventory-recognition",
    "journals",
    "trial-balance",
    "ageing",
    "billing-settings",
  ]) {
    await page.goto("/finance/" + section);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  }
  expect(
    (
      await page.request.post("/api/finance/commands", {
        headers: { Origin: origin },
        data: {
          requestId: randomUUID(),
          command: {
            type: "configureBilling",
            name: "Forbidden",
            address: "Test",
            stateCode: "29",
            registered: false,
            prefix: "BAD",
            evidence: "Unauthorised config",
          },
        },
      })
    ).status(),
  ).toBe(403);
  await page.context().clearCookies();
  await login(page, "sales");
  expect((await page.request.get("/api/finance/trial-balance")).status()).toBe(
    403,
  );
  const invoices = await page.request.get("/api/finance/invoices");
  expect(invoices.ok()).toBe(true);
  for (const i of await invoices.json()) {
    expect(i.postingEvidence).toBeUndefined();
    for (const l of i.items) expect(l.cost).toBeUndefined();
  }
  await page.goto("/finance/journals");
  await expect(page).toHaveURL(/\/forbidden$/);
  await page.context().clearCookies();
  await login(page, "driver");
  expect((await page.request.get("/api/finance/invoices")).status()).toBe(403);
  expect(
    (await page.request.get("/api/finance/document?id=unknown")).status(),
  ).toBe(403);
});
