import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { db } from "../../src/lib/db";
import { initFixture } from "../helpers/historical";
import { signOut } from "../helpers/ui";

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

test("UI-01 command palette finds pages and records; + New, theme and sign out work", async ({
  page,
}) => {
  await login(page, "owner");
  await expect(page).toHaveTitle(/· SK Chicken$/);
  // Keyboard shortcuts attach after hydration.
  await page.waitForLoadState("networkidle");
  const dialog = page.getByRole("dialog", { name: "Search pages and records" });
  // The shortcut listener can attach slightly after network idle in production
  // builds; retry the key press until the palette opens.
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.keyboard.press("Control+k");
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15000 });
  await dialog.getByRole("combobox").fill("ageing");
  await expect(
    dialog.getByRole("option", { name: /Billing and ledgers/ }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/finance\/invoices$/);
  const customer = await db.customer.findFirstOrThrow({
    where: { active: true },
    orderBy: { createdAt: "desc" },
  });
  await page.keyboard.press("Control+k");
  await dialog.getByRole("combobox").fill(customer.code);
  const hit = dialog.getByRole("option", {
    name: new RegExp(customer.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
  });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(new RegExp("/customers\\?id=" + customer.id));
  await page.getByRole("button", { name: "Create new" }).click();
  await expect(page.getByRole("menuitem", { name: "Order" })).toBeVisible();
  await page.keyboard.press("Escape");
  const before = await page.evaluate(() =>
    document.documentElement.getAttribute("data-theme"),
  );
  await page.getByRole("button", { name: /Change theme/ }).click();
  const after = await page.evaluate(() =>
    document.documentElement.getAttribute("data-theme"),
  );
  expect(after).not.toBe(before);
  await page.reload();
  expect(
    await page.evaluate(() =>
      document.documentElement.getAttribute("data-theme"),
    ),
  ).toBe(after);
  await signOut(page);
  await expect(page).toHaveURL(/\/login$/);
});

test("UI-02 required confirmations appear and Cancel sends nothing", async ({
  page,
}) => {
  await login(page, "owner");
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/commands"))
      posts.push(r.url());
  });
  await page.goto("/closing");
  await page.getByRole("button", { name: "Open day review" }).click();
  let dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Open the closing review");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/exceptions");
  await page
    .getByRole("button", { name: "Scan for historical exceptions" })
    .click();
  dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Scan historical deliveries");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(posts).toEqual([]);
});

test("UI-03 payments collect loads with at most three API requests", async ({
  page,
}) => {
  await login(page, "owner");
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) calls.push(new URL(r.url()).pathname);
  });
  await page.goto("/payments/collect", { waitUntil: "networkidle" });
  expect(
    calls.filter((c) => c.startsWith("/api/payments/customer-invoices")),
  ).toEqual([]);
  expect(calls.length).toBeLessThanOrEqual(3);
});
