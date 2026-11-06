import "dotenv/config";
import { test, expect } from "@playwright/test";
import { db } from "../../src/lib/db";
import { signOut } from "../helpers/ui";
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});
test.afterAll(async () => {
  await db.$disconnect();
});
test("anonymous routes reject unauthenticated access", async ({
  page,
  request,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  expect((await request.get("/api/dashboard")).status()).toBe(401);
  expect((await request.get("/api/audit")).status()).toBe(401);
});
for (const role of ["owner", "sales", "driver", "accountant"]) {
  test(`${role} sign in, authorisation and sign out`, async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill(`${role}@skchicken.local`);
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.SEED_PASSWORD!);
    await page.getByRole("button", { name: "Sign in →" }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    // The dashboard shows live data with a freshness line instead of a status pill.
    await expect(
      page.getByRole("heading", { level: 1, name: "Overview" }),
    ).toBeVisible();
    await expect(
      page.getByText(/Updated \d{1,2}:\d{2}\s?(am|pm) IST/i),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const audit = await page.request.get("/api/audit");
    expect(audit.status()).toBe(role === "owner" ? 200 : 403);
    if (role !== "owner") {
      await page.goto("/audit");
      await expect(page).toHaveURL(/\/forbidden$/);
      await page.goto("/dashboard");
    }
    if (role === "driver") {
      await expect(
        page.getByRole("link", { name: "Accounts", exact: true }),
      ).toHaveCount(0);
      const response = await page.request.get("/api/dashboard");
      expect((await response.json()).metrics).not.toHaveProperty(
        "cashCollections",
      );
    }
    if (role === "owner")
      await page.screenshot({
        path: `test-results/${test.info().project.name}-dashboard.png`,
        fullPage: true,
      });
    await signOut(page);
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get("/api/dashboard")).status()).toBe(401);
    expect(
      await db.auditLog.count({
        where: {
          action: "AUTH_SIGN_OUT",
          actor: { email: `${role}@skchicken.local` },
        },
      }),
    ).toBeGreaterThan(0);
  });
}

test("rejects wrong passwords, signup and cross-origin login", async ({
  page,
  request,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("owner@skchicken.local");
  await page.getByLabel("Password", { exact: true }).fill("Wrong-password-123");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  const signup = await request.post("/api/auth/sign-up/email", {
    data: {
      email: "intruder@example.com",
      password: "Unexpected-password-123",
      name: "Intruder",
      role: "OWNER",
    },
  });
  expect(signup.ok()).toBe(false);
  const crossOrigin = await request.post("/api/auth/sign-in/email", {
    headers: { Origin: "https://untrusted.example" },
    data: {
      email: "owner@skchicken.local",
      password: process.env.SEED_PASSWORD,
    },
  });
  expect(crossOrigin.status()).toBe(403);
});
test("deactivated users lose access immediately", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("sales@skchicken.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  try {
    await db.user.update({
      where: { email: "sales@skchicken.local" },
      data: { active: false },
    });
    expect((await page.request.get("/api/dashboard")).status()).toBe(401);
  } finally {
    await db.user.update({
      where: { email: "sales@skchicken.local" },
      data: { active: true },
    });
  }
});

test("login without JavaScript never submits credentials in the URL", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:3000/login");
    await expect(page.locator("noscript")).toBeVisible();
    expect(await page.locator("noscript").textContent()).toBe(
      "JavaScript is required to sign in securely. Please enable it and reload.",
    );
    await page.getByLabel("Email address").fill("no-js-test@example.invalid");
    await page
      .getByLabel("Password", { exact: true })
      .fill("Dummy-only-never-a-real-credential");
    const submitted = page.waitForRequest(
      (r) => r.isNavigationRequest() && r.method() === "POST",
    );
    await page.getByRole("button", { name: /Sign in/ }).click();
    const request = await submitted;
    expect(new URL(request.url()).pathname).toBe("/login");
    expect(new URL(request.url()).search).toBe("");
    expect(request.method()).toBe("POST");
    expect(new URL(page.url()).search).toBe("");
  } finally {
    await context.close();
  }
});
