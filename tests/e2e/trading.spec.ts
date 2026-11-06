import "dotenv/config";
import {
  test,
  expect,
  type Page,
  type APIRequestContext,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { businessDate } from "../../src/lib/trading/math";
import { acceptConfirmations, signOut } from "../helpers/ui";
test.use({ actionTimeout: 10000 });
const origin = "http://127.0.0.1:3000";
async function login(page: Page, role: string) {
  await db.rateLimit.deleteMany();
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
async function command(
  request: APIRequestContext,
  command: Record<string, unknown>,
  requestId = randomUUID(),
) {
  const r = await request.post("/api/trading/commands", {
    headers: { Origin: origin },
    data: { requestId, command },
  });
  expect(r.ok(), JSON.stringify(await r.json())).toBe(true);
  return (await r.json()) as {
    id: string;
    version: number;
    items: { id: string }[];
    addresses: { id: string }[];
  };
}
async function selectRecord(page: Page, text: string) {
  await page
    .getByRole("row")
    .filter({ hasText: text })
    .getByRole("button", { name: "Open", exact: true })
    .click();
}
async function search(page: Page, text: string) {
  await page.getByLabel("Search", { exact: true }).fill(text);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: text }).first(),
  ).toBeVisible();
}
test.afterAll(async () => db.$disconnect());
test("UAT browser: complete pieces workflow through working forms", async ({
  page,
}) => {
  test.setTimeout(120000);
  await acceptConfirmations(page);
  await login(page, "owner");
  const suffix = randomUUID().slice(0, 7);
  const product = "UAT Broiler " + suffix,
    customer = "UAT Hotel " + suffix,
    supplier = "UAT Farm " + suffix;
  await page.goto("/products");
  await page.getByRole("button", { name: "+ New product" }).click();
  await page.getByLabel("Code", { exact: true }).fill("BP-" + suffix);
  await page.getByLabel("Name", { exact: true }).fill(product);
  await page
    .getByLabel("Description", { exact: true })
    .fill("Whole broiler, sold by actual pieces");
  await page.getByLabel("Default selling rate").fill("120.00");
  await page.getByLabel("Default purchase rate").fill("80.00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await search(page, product);
  await page.goto("/customers");
  await page.getByRole("button", { name: "+ New customer" }).click();
  await page.getByLabel("Code", { exact: true }).fill("BC-" + suffix);
  await page.getByLabel("Name", { exact: true }).fill(customer);
  await page
    .getByLabel("Contact person", { exact: true })
    .fill("Hotel manager");
  await page.getByLabel("Mobile number", { exact: true }).fill("9876543210");
  await page
    .getByLabel("Billing address", { exact: true })
    .fill("12 Market Road");
  await page
    .getByLabel("Delivery address", { exact: true })
    .fill("Hotel kitchen, 12 Market Road");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await search(page, customer);
  await page.goto("/suppliers");
  await page.getByRole("button", { name: "+ New supplier" }).click();
  await page.getByLabel("Code", { exact: true }).fill("BS-" + suffix);
  await page.getByLabel("Name", { exact: true }).fill(supplier);
  await page.getByLabel("Contact person", { exact: true }).fill("Farm manager");
  await page.getByLabel("Mobile number", { exact: true }).fill("9876543211");
  await page.getByLabel("Address", { exact: true }).fill("Farm Road");
  await page
    .getByLabel("Product", { exact: true })
    .selectOption({ label: product + " [PIECE]" });
  await page.getByLabel("Purchase rate", { exact: true }).fill("80.00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await search(page, supplier);
  await page.goto("/purchases");
  await page.getByRole("button", { name: "+ New purchase" }).click();
  await page
    .getByLabel("Supplier", { exact: true })
    .selectOption({ label: supplier });
  await page
    .getByLabel("Supplier reference", { exact: true })
    .fill("FARM-" + suffix);
  await page.getByLabel("Purchase date", { exact: true }).fill(businessDate());
  await page
    .getByLabel("Product", { exact: true })
    .selectOption({ label: product + " [PIECE]" });
  await page.getByLabel("Quantity / weight", { exact: true }).fill("1000");
  await page.getByLabel("Purchase rate", { exact: true }).fill("80.00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await search(page, supplier);
  await selectRecord(page, supplier);
  await page
    .getByLabel("Actual received quantity", { exact: true })
    .fill("1000");
  await page
    .getByLabel("Expected quantity for this delivery", { exact: true })
    .fill("1000");
  await page
    .getByLabel("Unique lot / batch reference", { exact: true })
    .fill("BLOT-" + suffix);
  await page
    .getByRole("button", { name: "Post goods receipt", exact: true })
    .click();
  await expect(
    page.getByText("1000 received / 1000 expected", { exact: false }),
  ).toBeVisible();
  await page.goto("/orders");
  await page.getByRole("button", { name: "+ New order" }).click();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: customer });
  await page
    .getByLabel("Delivery address", { exact: true })
    .selectOption({ index: 1 });
  await page
    .getByLabel("Expected delivery date", { exact: true })
    .fill(businessDate());
  await page
    .getByLabel("Product", { exact: true })
    .selectOption({ label: product + " [PIECE]" });
  await page.getByLabel("Quantity / weight", { exact: true }).fill("500");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await search(page, customer);
  await selectRecord(page, customer);
  await page
    .getByRole("button", { name: "Confirm and reserve", exact: true })
    .click();
  await expect(
    page.getByRole("row").filter({ hasText: product }),
  ).toContainText("500.000");
  const order = await page.request.get(
    "/api/trading/orders?q=" + encodeURIComponent(customer),
  );
  const orderRecord = (await order.json())[0];
  await page.goto("/deliveries");
  await page
    .getByLabel("Vehicle registration / identification", { exact: true })
    .fill("KA01-UAT-" + suffix);
  await page
    .getByLabel("Driver", { exact: true })
    .selectOption({ label: "Delivery Team" });
  await page.getByLabel("Trip date", { exact: true }).fill(businessDate());
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await search(page, "KA01-UAT-" + suffix);
  await selectRecord(page, "KA01-UAT-" + suffix);
  await page.getByText("Add a dispatch plan", { exact: true }).click();
  await page.getByLabel("Find order by reference or customer").fill(customer);
  await page.getByRole("button", { name: "Find order", exact: true }).click();
  await page
    .getByLabel("Order line", { exact: true })
    .selectOption(orderRecord.items[0].id);
  await page.getByLabel("Quantity / weight", { exact: true }).fill("500");
  await page
    .getByRole("button", { name: "Save dispatch plan", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Confirm dispatch and load stock",
      exact: true,
    })
    .click();
  await expect(page.getByText("Loaded: 500", { exact: false })).toBeVisible();
  await page.screenshot({
    path: "test-results/" + test.info().project.name + "-phase2-loading.png",
    fullPage: true,
  });
  await signOut(page);
  await login(page, "driver");
  await page.goto("/deliveries");
  await search(page, "KA01-UAT-" + suffix);
  await selectRecord(page, "KA01-UAT-" + suffix);
  await page
    .getByLabel("Actual delivered quantity", { exact: true })
    .fill("480");
  await page.getByLabel("Return quantity", { exact: true }).fill("20");
  await page
    .getByLabel("Customer acknowledgement", { exact: false })
    .fill("Hotel manager");
  await page
    .getByLabel("Return / shortage / rejection reason", { exact: true })
    .fill("20 pieces not required, returned saleable");
  await page.context().setOffline(true);
  await page
    .getByRole("button", { name: "Save device draft", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Draft saved");
  await page.getByLabel("Actual delivered quantity", { exact: true }).fill("1");
  await page
    .getByRole("button", { name: "Restore draft", exact: true })
    .click();
  await expect(
    page.getByLabel("Actual delivered quantity", { exact: true }),
  ).toHaveValue("480");
  await page.context().setOffline(false);
  await page
    .getByRole("button", { name: "Confirm delivery outcome", exact: true })
    .click();
  await expect(
    page.getByText("Delivered: 480", { exact: false }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/" + test.info().project.name + "-phase2-delivery.png",
    fullPage: true,
  });
  await signOut(page);
  await login(page, "owner");
  const delivered = (
    await (await page.request.get("/api/trading/deliveries")).json()
  ).find(
    (d: { dispatchItem: { item: { order: { reference: string } } } }) =>
      d.dispatchItem.item.order.reference === orderRecord.reference,
  );
  await page.goto("/delivery-history?id=" + delivered.id);
  await page
    .getByLabel("Physical return verification / condition", { exact: true })
    .fill("20 pieces counted saleable at warehouse");
  await page
    .getByRole("button", { name: "Verify and post return", exact: true })
    .click();
  await expect(
    page.getByText("Resolved: 20 pieces counted saleable at warehouse", {
      exact: false,
    }),
  ).toBeVisible();
  const stock = await (
    await page.request.get(
      "/api/trading/stock?id=" + orderRecord.items[0].productId,
    )
  ).json();
  expect(stock[0]).toMatchObject({
    warehouse: "520.000",
    delivered: "480.000",
    returnPending: "0.000",
    difference: "0.000",
  });
  await page.goto("/stock?id=" + orderRecord.items[0].productId);
  const stockRow = page.getByRole("row").filter({ hasText: product });
  await expect(stockRow).toContainText("520.000");
  await expect(stockRow).toContainText("480.000");
  await page.screenshot({
    path:
      "test-results/" + test.info().project.name + "-phase2-reconciliation.png",
    fullPage: true,
  });
});
test("UAT browser: read-only accountant and forbidden API mutations", async ({
  page,
}) => {
  await login(page, "accountant");
  for (const path of [
    "/customers",
    "/suppliers",
    "/products",
    "/rates",
    "/orders",
    "/purchases",
    "/stock",
    "/movements",
    "/deliveries",
    "/delivery-history",
  ]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: /New (customer|supplier|product|order|purchase)/,
      }),
    ).toHaveCount(0);
  }
  const r = await page.request.post("/api/trading/commands", {
    headers: { Origin: origin },
    data: {
      requestId: randomUUID(),
      command: {
        type: "createTrip",
        driverId: "x",
        vehicle: "Denied",
        plannedDate: businessDate(),
      },
    },
  });
  expect(r.status()).toBe(403);
  await page.goto("/stock");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("UAT browser: kg order, safe API retries and cross-origin protection", async ({
  page,
}) => {
  await login(page, "owner");
  const suffix = randomUUID().slice(0, 7);
  const product = await command(page.request, {
    type: "saveProduct",
    code: "KG-" + suffix,
    name: "UAT dressed chicken " + suffix,
    unit: "KG",
    sellingRate: "220.50",
    purchaseRate: "160.25",
    active: true,
    reason: "UAT measured weight",
  });
  const customer = await command(page.request, {
    type: "saveCustomer",
    code: "KGC-" + suffix,
    name: "UAT Kitchen " + suffix,
    contact: "Kitchen",
    mobile: "9876543210",
    billingAddress: "Kitchen",
    addresses: [{ label: "Kitchen", address: "Kitchen door" }],
  });
  const order = await command(page.request, {
    type: "saveOrder",
    customerId: customer.id,
    addressId: customer.addresses[0].id,
    deliveryDate: businessDate(),
    reason: "Weight booking",
    items: [{ productId: product.id, quantity: "2.125" }],
  });
  await page.goto("/orders?id=" + order.id);
  await expect(
    page.getByRole("cell", { name: "2.125", exact: true }).first(),
  ).toBeVisible();
  const cross = await page.request.post("/api/trading/commands", {
    headers: { Origin: "https://untrusted.example" },
    data: {
      requestId: randomUUID(),
      command: { type: "confirmOrder", id: order.id, version: order.version },
    },
  });
  expect(cross.status()).toBe(403);
  const key = randomUUID();
  await command(
    page.request,
    { type: "confirmOrder", id: order.id, version: order.version },
    key,
  );
  await command(
    page.request,
    { type: "confirmOrder", id: order.id, version: order.version },
    key,
  );
});
