import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { initFixture, legacy, run } from "../helpers/historical";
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
async function review(page: Page, label: string, quantity?: string) {
  const details = page
    .locator("details")
    .filter({ has: page.locator("summary", { hasText: label }) });
  await details.locator("summary").click();
  await details
    .getByLabel("Review reason")
    .fill("Browser synthetic review of scale evidence");
  await details
    .getByLabel("Evidence reference and findings")
    .fill("Synthetic weighbridge reference browser-22");
  if (quantity)
    await details.getByLabel("Verified delivered kg").fill(quantity);
  await acceptConfirmations(page);
  await details.getByRole("button", { name: label, exact: true }).click();
}
test("HIST-UI-01 Owner reviews evidenced KG correction on the actual form", async ({
  page,
}, info) => {
  const f = await legacy();
  await run({ type: "scanHistoricalExceptions" });
  const issue = await db.historicalException.findFirstOrThrow({
    where: { deliveryId: f.deliveryId },
  });
  await login(page);
  await page.goto("/exceptions?id=" + issue.id);
  await expect(
    page.getByText("Billing blocked", { exact: true }),
  ).toBeVisible();
  await review(page, "Start Owner review");
  await expect(page.getByText(/UNDER_REVIEW \| Origin/)).toBeVisible();
  await review(page, "Approve evidenced KG correction", "9");
  await expect(
    page.getByText("Operationally invoice-ready", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/RESOLVED \| Origin/)).toBeVisible();
  await page.screenshot({
    path: "docs/evidence/phase3c/review-" + info.project.name + ".png",
    fullPage: true,
  });
  const source = await db.deliveryConfirmation.findUniqueOrThrow({
    where: { id: f.deliveryId },
  });
  expect(source.delivered.toString()).toBe("10");
  expect(source.measuredWeightKg?.toString()).toBe("9");
  await page.getByRole("link", { name: "Original delivery" }).click();
  await expect(
    page.getByText("Operationally invoice-ready", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Historical KG conflict:/)).toHaveCount(0);
});
test("HIST-UI-02 existing audit fixtures remain blocked with original evidence", async ({
  page,
}) => {
  await login(page);
  await page.goto("/exceptions?id=cmvuw88as003dqk7gm4woazyz");
  await expect(
    page.getByText("Billing blocked", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/FLAGGED \| Origin: AUTOMATED_TEST/),
  ).toBeVisible();
  await page.getByText("Preserved original evidence", { exact: true }).click();
  await expect(page.getByText(/Original delivered: 10/)).toBeVisible();
  const response = await page.request.get(
    "/api/trading/billing-readiness?id=cmvuw88as003dqk7gm4woazyz",
  );
  expect(response.ok()).toBe(true);
  expect((await response.json())[0].invoiceReady).toBe(false);
});
test("HIST-UI-03 Accountant can inspect but cannot approve by direct API", async ({
  page,
}) => {
  await login(page, "accountant");
  await page.goto("/exceptions?id=cmvuw88as003dqk7gm4woazyz");
  await expect(
    page.getByText("Billing blocked", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Start Owner review", { exact: true }),
  ).toHaveCount(0);
  const response = await page.request.post("/api/trading/commands", {
    headers: { Origin: origin },
    data: {
      requestId: randomUUID(),
      command: { type: "scanHistoricalExceptions" },
    },
  });
  expect(response.status()).toBe(403);
});
test("HIST-UI-04 Driver and Sales cannot read reviews or approve through APIs", async ({
  page,
}) => {
  for (const role of ["driver", "sales"]) {
    await login(page, role);
    for (const resource of ["exceptions", "billing-readiness"]) {
      expect(
        (await page.request.get("/api/trading/" + resource)).status(),
      ).toBe(403);
    }
    const response = await page.request.post("/api/trading/commands", {
      headers: { Origin: origin },
      data: {
        requestId: randomUUID(),
        command: {
          type: "reviewException",
          exceptionId: "hx_fake",
          expectedSequence: 0,
          decision: "START",
          reason: "forged",
          evidence: "forged evidence",
        },
      },
    });
    expect(response.status()).toBe(403);
    await page.context().clearCookies();
  }
});
