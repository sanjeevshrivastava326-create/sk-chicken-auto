import "dotenv/config";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture } from "../helpers/historical";
import { metaSign } from "../../src/lib/integrations/whatsapp/provider";
import { processNotifications } from "../../src/lib/integrations/whatsapp/service";
import { acceptConfirmations } from "../helpers/ui";

// Mock WhatsApp provider only (WHATSAPP_PROVIDER=mock): nothing reaches Meta or a phone.
const origin = "http://127.0.0.1:3000";
const evidenceDir = "docs/evidence/phase4";
test.beforeAll(async () => {
  await initFixture();
  await mkdir(evidenceDir, { recursive: true });
  // Drain earlier synthetic backlog so this test's notification is processed promptly.
  for (let i = 0; i < 20 && (await processNotifications(200)).length; i++);
});
test.beforeEach(async () => {
  await db.rateLimit.deleteMany();
});
test.afterAll(() => db.$disconnect());
const dialogs = new WeakSet<Page>();
async function login(page: Page, role: string) {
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
      r.url().endsWith("/api/integrations/messaging/commands") &&
      r.request().method() === "POST",
  );
  await button.click();
  const r = await response;
  expect(r.ok(), await r.text()).toBe(true);
  return r.json();
}
async function webhook(
  value: Record<string, unknown>,
  secret = process.env.WHATSAPP_APP_SECRET!,
) {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                phone_number_id:
                  process.env.WHATSAPP_PHONE_NUMBER_ID ?? "mock-phone-number",
              },
              ...value,
            },
          },
        ],
      },
    ],
  });
  return fetch(origin + "/api/webhooks/whatsapp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-hub-signature-256": metaSign(raw, secret),
    },
    body: raw,
  });
}

test("WA-UI-01 template, consent, invoice notification, delivery status and STOP opt-out", async ({
  page,
}, info) => {
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  const posted = await fin({ type: "postInvoice", id: draft.id });
  const phone =
    "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
  const customerCode = (
    await db.customer.findUniqueOrThrow({ where: { id: f.customer.id } })
  ).code;

  await login(page, "owner");
  await page.goto("/integrations/whatsapp-templates");
  const tf = page.locator("form").filter({
    has: page.getByRole("button", { name: "Save template version" }),
  });
  await tf.getByLabel("Message type").selectOption("INVOICE_NOTIFICATION");
  await tf.getByLabel("Meta template name").fill("skc_invoice_notification");
  await tf.getByLabel("Meta approval status").selectOption("APPROVED");
  await tf
    .getByLabel(/Approval evidence/)
    .fill("Synthetic approval reference (test only)");
  await submit(page, tf.getByRole("button", { name: "Save template version" }));

  await login(page, "accountant");
  await page.goto("/integrations/customer-consent");
  await page
    .getByLabel("Search customer name, code or mobile")
    .fill(customerCode);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page
    .getByRole("row")
    .filter({ hasText: customerCode })
    .getByRole("button", { name: "Open" })
    .click();
  const cf = page
    .locator("form")
    .filter({ has: page.getByRole("button", { name: "Record consent" }) });
  await cf.getByLabel("WhatsApp number with country code").fill(phone);
  await cf
    .getByLabel("How consent was given")
    .fill("Customer agreed by phone (synthetic)");
  await cf.getByLabel("payment link").check();
  await submit(page, cf.getByRole("button", { name: "Record consent" }));
  await expect(
    page.getByRole("row").filter({ hasText: customerCode }),
  ).toContainText("OPTED IN");
  await page.screenshot({
    path: `${evidenceDir}/whatsapp-consent-${info.project.name}.png`,
    fullPage: true,
  });

  const outbox = await db.notificationOutbox.findUniqueOrThrow({
    where: { dedupeKey: "INVOICE_NOTIFICATION:" + draft.id },
  });
  await page.goto("/integrations/notifications");
  for (let i = 0; i < 5; i++) {
    await submit(page, page.getByRole("button", { name: "Send pending now" }));
    const [s] = await db.$queryRaw<
      { status: string }[]
    >`SELECT status FROM "NotificationState" WHERE id=${outbox.id}`;
    if (s.status === "SENT") break;
    await page.reload();
  }
  const sent = await db.notificationAttempt.findFirstOrThrow({
    where: { outboxId: outbox.id, outcome: "SENT" },
  });
  expect(sent.phone).toBe(phone);
  expect((sent.variables as Record<string, string>).invoice_number).toBe(
    posted.number,
  );

  // Signed delivery receipts from Meta update the status; an unsigned one is refused.
  expect(
    (
      await webhook(
        {
          statuses: [
            { id: sent.providerMessageId, status: "read", timestamp: "200" },
          ],
        },
        "wrong-secret-value-12345",
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await webhook({
        statuses: [
          { id: sent.providerMessageId, status: "delivered", timestamp: "100" },
        ],
      })
    ).status,
  ).toBe(200);
  await page.goto("/integrations/message-history");
  await page.getByLabel("Search customer, number or text").fill(phone);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "To customer" }).first(),
  ).toContainText("delivered");
  await page.screenshot({
    path: `${evidenceDir}/whatsapp-history-${info.project.name}.png`,
    fullPage: true,
  });

  expect(
    (
      await webhook({
        messages: [
          {
            from: phone,
            id: "wamid.ui" + randomUUID(),
            timestamp: String(Math.floor(Date.now() / 1000)),
            type: "text",
            text: { body: "STOP" },
          },
        ],
      })
    ).status,
  ).toBe(200);
  await page.goto("/integrations/customer-consent");
  await page
    .getByLabel("Search customer name, code or mobile")
    .fill(customerCode);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("row").filter({ hasText: customerCode }),
  ).toContainText("OPTED OUT");
  await page.goto("/integrations/notifications");
  await expect(
    page.getByRole("heading", { name: "Notification status" }),
  ).toBeVisible();
  await page.screenshot({
    path: `${evidenceDir}/whatsapp-notifications-${info.project.name}.png`,
    fullPage: true,
  });
});

test("WA-UI-02 webhook handshake and role limits", async ({ page }) => {
  const token = process.env.WHATSAPP_VERIFY_TOKEN!;
  const ok = await fetch(
    `${origin}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=987654`,
  );
  expect(ok.status).toBe(200);
  expect(await ok.text()).toBe("987654");
  expect(
    (
      await fetch(
        `${origin}/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong-token-value-zz&hub.challenge=1`,
      )
    ).status,
  ).toBe(403);
  await login(page, "sales");
  await page.goto("/integrations/customer-consent");
  await expect(
    page.getByRole("heading", { name: "Customer consent and preferences" }),
  ).toBeVisible();
  await page.goto("/integrations/notifications");
  await expect(page).toHaveURL(/\/forbidden$/);
  expect(
    (
      await page.request.get("/api/integrations/messaging/notifications")
    ).status(),
  ).toBe(403);
  const r = await page.request.post("/api/integrations/messaging/commands", {
    headers: { origin, "content-type": "application/json" },
    data: {
      requestId: randomUUID(),
      command: { type: "processNotifications" },
    },
  });
  expect(r.status()).toBe(403);
  await login(page, "driver");
  expect(
    (await page.request.get("/api/integrations/messaging/consent")).status(),
  ).toBe(403);
});
