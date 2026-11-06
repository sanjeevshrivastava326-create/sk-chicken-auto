import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { businessDate } from "../../src/lib/trading/math";
import { acceptConfirmations, signOut } from "../helpers/ui";
const origin = "http://127.0.0.1:3000";
test.use({ actionTimeout: 10000 });
test.beforeEach(async () => db.rateLimit.deleteMany());
test.afterAll(async () => db.$disconnect());
async function login(page: Page, role = "owner") {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(role + "@skchicken.local");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await page.getByRole("button", { name: /Sign in/ }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // The dashboard shows live data with a freshness line instead of a status pill.
  await expect(
    page.getByText(/Updated \d{1,2}:\d{2}\s?(am|pm) IST/i),
  ).toBeVisible();
}
async function command(page: Page, command: Record<string, unknown>) {
  const response = await page.request.post("/api/trading/commands", {
    headers: { Origin: origin },
    data: { requestId: randomUUID(), command },
  });
  expect(response.ok()).toBe(true);
  return (await response.json()) as {
    id: string;
    version: number;
    addresses: { id: string }[];
    items: { id: string }[];
  };
}
test("AUD-UI-01 all owner screens render and recover from a failed request", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await login(page);
  for (const path of [
    "dashboard",
    "customers",
    "suppliers",
    "products",
    "rates",
    "orders",
    "purchases",
    "stock",
    "movements",
    "deliveries",
    "delivery-history",
    "audit",
    "accounts",
    "demo",
  ]) {
    await page.goto("/" + path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByText("Loading records...", { exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: "test-results/audit-" + info.project.name + "-" + path + ".png",
      fullPage: true,
    });
  }
  await page.route("**/api/trading/customers?*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Audit simulated temporary failure" }),
    }),
  );
  await page.goto("/customers");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Audit simulated temporary failure",
  );
  await page.unroute("**/api/trading/customers?*");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  await page
    .getByLabel("Search", { exact: true })
    .fill("NoSuchAuditCustomer-" + randomUUID());
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("No matching records yet.")).toBeVisible();
});
test("AUD-SEC-01 cookies, role escalation, validation, session expiry and logout revocation", async ({
  page,
}) => {
  await login(page, "sales");
  const cookies = await page.context().cookies();
  const sessionCookie = cookies.find((c) => c.name.includes("session_token"));
  expect(sessionCookie?.httpOnly).toBe(true);
  expect(sessionCookie?.sameSite).toBe("Lax");
  const before = await db.user.findUniqueOrThrow({
    where: { email: "sales@skchicken.local" },
  });
  await page.request.post("/api/auth/update-user", {
    headers: { Origin: origin },
    data: { role: "OWNER", active: false },
  });
  const after = await db.user.findUniqueOrThrow({ where: { id: before.id } });
  expect(after.role).toBe("SALES");
  expect(after.active).toBe(true);
  for (const resource of ["suppliers", "purchases", "trips", "deliveries"])
    expect((await page.request.get("/api/trading/" + resource)).status()).toBe(
      403,
    );
  const invalid = await page.request.post("/api/trading/commands", {
    headers: { Origin: origin },
    data: {
      requestId: randomUUID(),
      command: { type: "saveOrder", bypass: true },
    },
  });
  expect(invalid.status()).toBe(422);
  const injection = await page.request.get(
    "/api/trading/customers?q=" +
      encodeURIComponent("'; DROP TABLE Customer; --"),
  );
  expect(injection.status()).toBe(200);
  expect(await injection.json()).toEqual([]);
  const session = await (
    await page.request.get("/api/auth/get-session")
  ).json();
  await db.session.update({
    where: { id: session.session.id },
    data: { expiresAt: new Date(Date.now() - 60000) },
  });
  expect((await page.request.get("/api/dashboard")).status()).toBe(401);
  await db.rateLimit.deleteMany();
  await login(page, "sales");
  const validCookies = await page.context().cookies();
  await signOut(page);
  await expect(page).toHaveURL(/\/login$/);
  await page.context().addCookies(validCookies);
  expect((await page.request.get("/api/dashboard")).status()).toBe(401);
});
test("AUD-SEC-02 login throttles repeated invalid passwords", async ({
  request,
}) => {
  const statuses: number[] = [];
  for (let n = 0; n < 6; n++) {
    const r = await request.post("/api/auth/sign-in/email", {
      headers: { Origin: origin, "X-Forwarded-For": "198.51.100.71" },
      data: {
        email: "owner@skchicken.local",
        password: "Audit-wrong-password-123",
      },
    });
    statuses.push(r.status());
  }
  expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
  expect(statuses[5]).toBe(429);
});
test("AUD-UI-02 device storage failure is shown as a recoverable draft error", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  await login(page);
  await acceptConfirmations(page);
  const suffix = randomUUID().slice(0, 8);
  const p = await command(page, {
    type: "saveProduct",
    code: "UIAUD-" + suffix,
    name: "UI audit product " + suffix,
    unit: "PIECE",
    sellingRate: "10.00",
    purchaseRate: "5.00",
    active: true,
    reason: "Audit",
  });
  const c = await command(page, {
    type: "saveCustomer",
    code: "UIAUD-C-" + suffix,
    name: "UI audit customer " + suffix,
    contact: "Audit",
    mobile: "9876543210",
    billingAddress: "Audit",
    addresses: [{ label: "Kitchen", address: "Audit kitchen" }],
  });
  await command(page, {
    type: "adjustStock",
    productId: p.id,
    quantity: "10",
    direction: "IN",
    kind: "OPENING",
    unitCost: "5.00",
    lotReference: randomUUID(),
    reason: "Audit",
  });
  const o = await command(page, {
    type: "saveOrder",
    customerId: c.id,
    addressId: c.addresses[0].id,
    deliveryDate: businessDate(),
    reason: "Audit",
    items: [{ productId: p.id, quantity: "10" }],
  });
  await command(page, { type: "confirmOrder", id: o.id, version: o.version });
  const driver = await db.user.findUniqueOrThrow({
    where: { email: "driver@skchicken.local" },
  });
  const t = await command(page, {
    type: "createTrip",
    driverId: driver.id,
    vehicle: "UIAUD-" + suffix,
    plannedDate: businessDate(),
  });
  const d = await command(page, {
    type: "planDispatch",
    tripId: t.id,
    items: [{ orderItemId: o.items[0].id, quantity: "10" }],
  });
  await command(page, { type: "confirmDispatch", id: d.id });
  await page.goto("/deliveries?id=" + t.id);
  await page
    .getByRole("row")
    .filter({ hasText: "UIAUD-" + suffix })
    .getByRole("button", { name: "Open", exact: true })
    .click();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.name + ": " + e.message));
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException(
        "Audit simulated quota exceeded",
        "QuotaExceededError",
      );
    };
  });
  await page
    .getByRole("button", { name: "Save device draft", exact: true })
    .click();
  await page.screenshot({
    path: "test-results/audit-" + info.project.name + "-storage-error.png",
    fullPage: true,
  });
  await info.attach("browser-errors", {
    body: JSON.stringify(errors),
    contentType: "application/json",
  });
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  expect(errors).toEqual([]);
});

test("REM-UI-01 successful server save remains successful when draft cleanup fails", async ({
  page,
}) => {
  test.setTimeout(60000);
  await login(page);
  await acceptConfirmations(page);
  const suffix = randomUUID().slice(0, 8);
  const p = await command(page, {
    type: "saveProduct",
    code: "UIAUD-" + suffix,
    name: "UI audit product " + suffix,
    unit: "PIECE",
    sellingRate: "10.00",
    purchaseRate: "5.00",
    active: true,
    reason: "Audit",
  });
  const c = await command(page, {
    type: "saveCustomer",
    code: "UIAUD-C-" + suffix,
    name: "UI audit customer " + suffix,
    contact: "Audit",
    mobile: "9876543210",
    billingAddress: "Audit",
    addresses: [{ label: "Kitchen", address: "Audit kitchen" }],
  });
  await command(page, {
    type: "adjustStock",
    productId: p.id,
    quantity: "10",
    direction: "IN",
    kind: "OPENING",
    unitCost: "5.00",
    lotReference: randomUUID(),
    reason: "Audit",
  });
  const o = await command(page, {
    type: "saveOrder",
    customerId: c.id,
    addressId: c.addresses[0].id,
    deliveryDate: businessDate(),
    reason: "Audit",
    items: [{ productId: p.id, quantity: "10" }],
  });
  await command(page, { type: "confirmOrder", id: o.id, version: o.version });
  const driver = await db.user.findUniqueOrThrow({
    where: { email: "driver@skchicken.local" },
  });
  const t = await command(page, {
    type: "createTrip",
    driverId: driver.id,
    vehicle: "UIAUD-" + suffix,
    plannedDate: businessDate(),
  });
  const d = await command(page, {
    type: "planDispatch",
    tripId: t.id,
    items: [{ orderItemId: o.items[0].id, quantity: "10" }],
  });
  await command(page, { type: "confirmDispatch", id: d.id });
  await page.goto("/deliveries?id=" + t.id);
  await page
    .getByRole("row")
    .filter({ hasText: "UIAUD-" + suffix })
    .getByRole("button", { name: "Open", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save device draft", exact: true })
    .click();
  await page.evaluate(() => {
    Storage.prototype.removeItem = () => {
      throw new DOMException("Cleanup blocked", "SecurityError");
    };
  });
  await page
    .getByLabel("Actual delivered quantity", { exact: true })
    .fill("10");
  await page
    .getByLabel("Customer acknowledgement (name; required if delivered)", {
      exact: true,
    })
    .fill("Recipient verified");
  const requestIds: string[] = [];
  await page.route("**/api/trading/commands", async (route) => {
    requestIds.push(route.request().postDataJSON().requestId);
    if (requestIds.length === 1)
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Simulated temporary save failure" }),
      });
    else await route.continue();
  });
  await page
    .getByRole("button", { name: "Confirm delivery outcome", exact: true })
    .click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Simulated temporary save failure",
  );
  await expect(
    page.getByText("Saved successfully.", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Confirm delivery outcome", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Confirm delivery outcome", exact: true })
    .click();
  expect(requestIds).toHaveLength(2);
  expect(requestIds[1]).toBe(requestIds[0]);
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Saved on server",
  );
  await expect(
    page.getByRole("button", { name: "Confirm delivery outcome", exact: true }),
  ).toBeDisabled();
  const saved = await db.deliveryConfirmation.count({
    where: { dispatchItemId: d.items[0].id },
  });
  expect(saved).toBe(1);
});
