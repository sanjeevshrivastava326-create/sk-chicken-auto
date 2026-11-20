import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { acceptConfirmations } from "../helpers/ui";

// The simple delivery book: driver makes a signed receipt with split payment,
// collects the rest, logs an expense and hands over cash; the owner sees it.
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
  await expect(page).toHaveURL(/\/(dashboard|today)$/);
}

test("BK-E1 signed receipt, due collection, expense and handover", async ({
  page,
}) => {
  const shop = "E2E Shop " + randomUUID().slice(0, 6);
  await login(page, "owner");
  await page.goto("/shops?new=1");
  await page.getByLabel("Shop name").fill(shop);
  await page.getByLabel("Mobile").fill("9812345678");
  await page.getByLabel("Rate (₹ per kg)").fill("180");
  await page.getByRole("button", { name: "Add shop" }).click();
  await expect(page).toHaveURL(/\/shops\/[^?]+$/);
  await expect(page.getByRole("heading", { name: shop })).toBeVisible();

  await login(page, "driver");
  await page.goto("/receipts/new");
  await page.getByPlaceholder("Type shop name or mobile").fill(shop);
  await page.getByRole("button", { name: new RegExp(shop) }).click();
  await page.getByLabel("Weight (kg)").fill("10");
  await expect(page.getByText("₹1,800.00").first()).toBeVisible();
  await page.getByRole("radio", { name: "Cash + UPI" }).click();
  await page.getByLabel("Cash received (₹)").fill("1000");
  await page.getByLabel("UPI received (₹)").fill("500");
  await page.getByLabel("Signed by").fill("Shop owner");
  // Saving without a signature is refused.
  await page.getByRole("button", { name: /Save receipt/ }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Shop owner must sign" }),
  ).toBeVisible();
  const pad = page.locator(".bk-sign-canvas");
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++)
    await page.mouse.move(
      box.x + 20 + i * 12,
      box.y + box.height / 2 + (i % 2 ? 20 : -20),
    );
  await page.mouse.up();
  await page.getByRole("button", { name: /Save receipt/ }).click();
  await expect(page).toHaveURL(/\/receipts\/.+saved=1/);
  await expect(page.getByText(/Receipt R\d+ saved/)).toBeVisible();
  await expect(page.getByText("₹300.00").first()).toBeVisible(); // on credit

  await page.goto("/collect");
  await page.getByPlaceholder("Type shop name or mobile").fill(shop);
  await page.getByRole("button", { name: new RegExp(shop) }).click();
  await page.getByLabel("Cash (₹)").fill("300");
  await page.getByRole("button", { name: /Save payment/ }).click();
  await expect(page).toHaveURL(/paid=P\d+/);
  await expect(
    page.getByText("No due").or(page.getByText("₹0.00")).first(),
  ).toBeVisible();

  await page.goto("/trip-expenses");
  await page.getByRole("radio", { name: "Food" }).click();
  await page.getByLabel("Amount (₹)").fill("120");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect(page.getByText("Expense saved")).toBeVisible();

  await page.goto("/cash");
  await page.getByLabel("Amount (₹)").fill("100");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Waiting for owner").first()).toBeVisible();

  await login(page, "owner");
  await acceptConfirmations(page);
  await page.goto("/drivers");
  await page.getByRole("button", { name: "Received" }).first().click();
  await expect(page.getByText("Handover confirmed")).toBeVisible();
  await page.goto("/receipts?range=7d");
  await expect(page.getByText(shop).first()).toBeVisible();
});

test("BK-E2 drivers cannot open owner screens", async ({ page }) => {
  await login(page, "driver");
  await page.goto("/drivers");
  await expect(page).toHaveURL(/forbidden/);
});
