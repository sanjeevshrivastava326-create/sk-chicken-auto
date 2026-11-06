import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture, owner, driver } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { metaSign } from "../../src/lib/integrations/whatsapp/provider";
import {
  readDocumentToken,
  documentToken,
} from "../../src/lib/integrations/documents";
import {
  KINDS,
  TEMPLATE_VARIABLES,
} from "../../src/lib/integrations/whatsapp/messages";
import {
  executeMessagingCommand,
  receiveWhatsAppWebhook,
  sendNotification,
  processNotifications,
  verifyWebhookChallenge,
  MAX_SEND_TRIES,
} from "../../src/lib/integrations/whatsapp/service";
import { readMessaging } from "../../src/lib/integrations/whatsapp/queries";

// Mock WhatsApp provider only: no message reaches Meta or a real phone.
const appSecret = "test-only-app-secret-" + randomUUID();
process.env.WHATSAPP_PROVIDER = "mock";
process.env.WHATSAPP_APP_SECRET = appSecret;
process.env.WHATSAPP_VERIFY_TOKEN = "test-only-verify-token-123";
process.env.DOCUMENT_LINK_SECRET =
  "test-only-document-link-secret-" + randomUUID();
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
const PHONE_ID = "mock-phone-number";
let accountant: string, sales: string;
const evidence = "Synthetic WhatsApp test evidence";
const msg = (command: Record<string, unknown>, actor = owner) =>
  executeMessagingCommand(actor, {
    requestId: randomUUID(),
    command,
  }) as Promise<Record<string, unknown>>;
const phone = () =>
  "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
beforeAll(async () => {
  await initFixture();
  accountant = (
    await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    })
  ).id;
  sales = (
    await db.user.findUniqueOrThrow({
      where: { email: "sales@skchicken.local" },
    })
  ).id;
  for (const kind of KINDS)
    await msg({
      type: "configureTemplate",
      kind,
      name: "skc_" + kind.toLowerCase(),
      language: "en",
      approval: "APPROVED",
      active: true,
      evidence: "Synthetic approved template (test only)",
    });
});
afterEach(() => {
  delete process.env.MOCK_WHATSAPP_DOWN;
  delete process.env.MOCK_WHATSAPP_FAIL_CODE;
});
afterAll(() => db.$disconnect());

async function customerFlow() {
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  const invoice = await fin({ type: "postInvoice", id: draft.id });
  return {
    f,
    invoiceId: draft.id,
    number: invoice.number,
    customerId: f.customer.id,
  };
}
const consent = (
  customerId: string,
  p: string,
  status = "OPTED_IN",
  disabledKinds: string[] = [],
  actor = accountant,
) =>
  msg(
    {
      type: "setConsent",
      customerId,
      status,
      phone: p,
      disabledKinds,
      evidence: "Customer agreed on order call (synthetic)",
    },
    actor,
  );
const outbox = (dedupeKey: string) =>
  db.notificationOutbox.findUniqueOrThrow({ where: { dedupeKey } });
async function state(id: string) {
  const [s] = await db.$queryRaw<
    {
      status: string;
      attempts: number;
      delivery: string | null;
      errorCode: string | null;
    }[]
  >`SELECT status,attempts,delivery,"errorCode" FROM "NotificationState" WHERE id=${id}`;
  return s;
}
const sent = (outboxId: string) =>
  db.notificationAttempt.findFirstOrThrow({
    where: { outboxId, outcome: "SENT" },
  });
async function webhook(value: Record<string, unknown>, secret = appSecret) {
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
              metadata: { phone_number_id: PHONE_ID },
              ...value,
            },
          },
        ],
      },
    ],
  });
  return receiveWhatsAppWebhook(raw, metaSign(raw, secret));
}

it("WA-01/02/14 order, dispatch, delivery and invoice notifications carry the right customer data", async () => {
  const x = await customerFlow();
  const p = phone();
  await consent(x.customerId, p);
  const order = await db.salesOrder.findFirstOrThrow({
    where: { customerId: x.customerId },
  });
  const o = await outbox("ORDER_CONFIRMATION:" + order.id);
  expect((await sendNotification(o.id)).outcome).toBe("SENT");
  const a = await sent(o.id);
  expect(a.phone).toBe(p);
  const v = a.variables as Record<string, string>;
  // jsonb reorders keys; positional order is checked on the sent message body.
  expect(Object.keys(v).sort()).toEqual(
    [...TEMPLATE_VARIABLES.ORDER_CONFIRMATION].sort(),
  );
  const out = await db.whatsAppMessage.findUniqueOrThrow({
    where: { providerMessageId: a.providerMessageId! },
  });
  expect(out.body).toBe(
    "skc_order_confirmation: " +
      TEMPLATE_VARIABLES.ORDER_CONFIRMATION.map((k) => v[k]).join(" | "),
  );
  expect(v.order_reference).toBe(order.reference);
  expect(v.items).toMatch(/500 PIECE @ INR 38\.00/);
  expect(v.delivery_date).toBe(order.deliveryDate);
  const dispatch = await db.notificationOutbox.findFirstOrThrow({
    where: { customerId: x.customerId, sourceType: "Dispatch" },
  });
  const delivery = await db.notificationOutbox.findFirstOrThrow({
    where: { customerId: x.customerId, sourceType: "Delivery" },
  });
  await sendNotification(dispatch.id);
  await sendNotification(delivery.id);
  expect(
    ((await sent(dispatch.id)).variables as Record<string, string>)
      .delivery_status,
  ).toBe("Dispatched");
  expect(
    ((await sent(delivery.id)).variables as Record<string, string>).quantity,
  ).toMatch(/^500 PIECE; acknowledged/);
  const inv = await outbox("INVOICE_NOTIFICATION:" + x.invoiceId);
  await sendNotification(inv.id);
  const iv = (await sent(inv.id)).variables as Record<string, string>;
  expect(iv).toMatchObject({
    invoice_number: x.number,
    invoice_amount: "INR 19000.00",
  });
  const token = new URL(iv.document_link).searchParams.get("token")!;
  expect(readDocumentToken(token)).toEqual({ kind: "inv", id: x.invoiceId });
  expect(readDocumentToken(token.slice(0, -2) + "xx")).toBeNull();
  expect(readDocumentToken(documentToken("inv", x.invoiceId, -1)!)).toBeNull();
});

it("WA-03 verified cash payment receipt reports amount, invoice and remaining outstanding", async () => {
  const x = await customerFlow();
  await consent(x.customerId, phone());
  const cash = (await fin(
    {
      type: "recordPayment",
      customerId: x.customerId,
      reference: randomUUID(),
      date: businessDate(),
      evidence,
      legs: [
        {
          method: "CASH",
          amount: "10000",
          denominations: [
            { value: "500", count: 10 },
            { value: "200", count: 25 },
          ],
        },
      ],
    },
    driver,
  )) as unknown as { payments: { id: string; reference: string }[] };
  await fin(
    {
      type: "allocatePayment",
      paymentId: cash.payments[0].id,
      date: businessDate(),
      reason: "Cash to invoice",
      evidence,
      allocations: [{ invoiceId: x.invoiceId, amount: "10000" }],
    },
    driver,
  );
  const o = await outbox("PAYMENT_CONFIRMATION:" + cash.payments[0].id);
  await sendNotification(o.id);
  expect((await sent(o.id)).variables).toMatchObject({
    amount: "INR 10000.00",
    payment_reference: cash.payments[0].reference,
    invoice_reference: x.number,
    outstanding: "INR 9000.00",
  });
});

it("WA-04 overdue reminders queue once per invoice per day for consenting customers", async () => {
  const [overdue] = await db.$queryRaw<
    { id: string; customerId: string }[]
  >`SELECT b.id,b."customerId" FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${businessDate()} AND NOT EXISTS(SELECT 1 FROM "NotificationOutbox" o WHERE o."customerId"=b."customerId" AND o.kind='OUTSTANDING_REMINDER' AND o."dedupeKey" LIKE ${"%:" + businessDate()}) LIMIT 1`;
  expect(overdue, "requires a retained overdue synthetic invoice").toBeTruthy();
  await consent(overdue.customerId, phone());
  const first = await msg(
    { type: "sendOutstandingReminders", customerId: overdue.customerId },
    accountant,
  );
  expect(first.queued as number).toBeGreaterThan(0);
  expect(
    (
      await msg(
        { type: "sendOutstandingReminders", customerId: overdue.customerId },
        accountant,
      )
    ).queued,
  ).toBe(0);
  const o = await outbox(
    "OUTSTANDING_REMINDER:" + overdue.id + ":" + businessDate(),
  );
  await sendNotification(o.id);
  const v = (await sent(o.id)).variables as Record<string, string>;
  expect(v.outstanding).toMatch(/^INR \d+\.\d{2}$/);
  await expect(
    msg({ type: "sendOutstandingReminders" }, driver),
  ).rejects.toThrow(/Forbidden/);
});

it("WA-05/06 only approved templates and consenting customers receive messages", async () => {
  const x = await customerFlow();
  const inv = await outbox("INVOICE_NOTIFICATION:" + x.invoiceId);
  expect((await sendNotification(inv.id)).outcome).toBe("SKIPPED");
  const p = phone();
  await consent(x.customerId, p, "OPTED_IN", ["INVOICE_NOTIFICATION"]);
  await msg({ type: "retryNotification", outboxId: inv.id }, accountant);
  expect((await state(inv.id)).status).toBe("SKIPPED");
  await consent(x.customerId, p);
  await msg({
    type: "configureTemplate",
    kind: "INVOICE_NOTIFICATION",
    name: "skc_invoice_notification",
    language: "en",
    approval: "PENDING",
    active: true,
    evidence: "Resubmitted to Meta (synthetic)",
  });
  await msg({ type: "retryNotification", outboxId: inv.id }, accountant);
  expect((await state(inv.id)).status).toBe("SKIPPED");
  await expect(
    msg(
      {
        type: "configureTemplate",
        kind: "INVOICE_NOTIFICATION",
        name: "x_y",
        language: "en",
        approval: "APPROVED",
        active: true,
        evidence,
      },
      accountant,
    ),
  ).rejects.toThrow(/Forbidden/);
  await msg({
    type: "configureTemplate",
    kind: "INVOICE_NOTIFICATION",
    name: "skc_invoice_notification",
    language: "en",
    approval: "APPROVED",
    active: true,
    evidence: "Approved by Meta (synthetic)",
  });
  await msg({ type: "retryNotification", outboxId: inv.id }, accountant);
  expect((await state(inv.id)).status).toBe("SENT");
  // Database refuses a send claim without consent even if the service were bypassed.
  const other = await customerFlow();
  const o2 = await outbox("INVOICE_NOTIFICATION:" + other.invoiceId);
  const t = await db.whatsAppTemplate.findFirstOrThrow({
    where: { kind: "INVOICE_NOTIFICATION" },
    orderBy: { version: "desc" },
  });
  await expect(
    db.notificationAttempt.create({
      data: {
        id: randomUUID(),
        outboxId: o2.id,
        attempt: 1,
        outcome: "SENDING",
        templateId: t.id,
        phone: phone(),
        detail: "bypass",
      },
    }),
  ).rejects.toThrow();
  await expect(
    consent(x.customerId, phone(), "OPTED_IN", [], driver),
  ).rejects.toThrow(/Forbidden/);
  await expect(readMessaging(driver, "notifications", {})).rejects.toThrow(
    /Forbidden/,
  );
  expect(await readMessaging(sales, "consent", {})).toBeTruthy();
  await expect(readMessaging(sales, "messages", {})).rejects.toThrow(
    /Forbidden/,
  );
});

it("WA-07/10 inbound STOP opts out, START restores, messages stored without creating orders", async () => {
  const x = await customerFlow();
  const p = phone();
  await consent(x.customerId, p);
  const orders = await db.salesOrder.count();
  const stop = await webhook({
    contacts: [{ wa_id: p, profile: { name: "Customer" } }],
    messages: [
      {
        from: p,
        id: "wamid.in" + randomUUID(),
        timestamp: String(Math.floor(Date.now() / 1000)),
        type: "text",
        text: { body: " stop " },
      },
    ],
  });
  expect(stop.body).toMatchObject({ messages: 1, optOuts: 1 });
  const inv = await outbox("INVOICE_NOTIFICATION:" + x.invoiceId);
  expect((await sendNotification(inv.id)).outcome).toBe("SKIPPED");
  await webhook({
    messages: [
      {
        from: p,
        id: "wamid.in" + randomUUID(),
        timestamp: "1",
        type: "text",
        text: { body: "Please send 200 kg tomorrow" },
      },
    ],
  });
  expect(await db.salesOrder.count()).toBe(orders);
  const stored = await db.whatsAppMessage.findMany({
    where: { phone: p, direction: "IN" },
  });
  expect(stored).toHaveLength(2);
  expect(stored.every((m) => m.customerId === x.customerId)).toBe(true);
  expect(
    (
      await webhook({
        messages: [
          {
            from: p,
            id: "wamid.in" + randomUUID(),
            timestamp: "1",
            type: "text",
            text: { body: "START" },
          },
        ],
      })
    ).body,
  ).toMatchObject({ optIns: 1 });
  await msg({ type: "retryNotification", outboxId: inv.id }, accountant);
  expect((await state(inv.id)).status).toBe("SENT");
});

it("WA-10 webhook validation: handshake, signature, phone number isolation and duplicates", async () => {
  const ok = new URLSearchParams({
    "hub.mode": "subscribe",
    "hub.verify_token": "test-only-verify-token-123",
    "hub.challenge": "1158201444",
  });
  expect(verifyWebhookChallenge(ok, "test-only-verify-token-123")).toBe(
    "1158201444",
  );
  ok.set("hub.verify_token", "wrong-token-value-xx");
  expect(verifyWebhookChallenge(ok, "test-only-verify-token-123")).toBeNull();
  const before = await db.whatsAppWebhook.count();
  expect(
    (await webhook({ messages: [] }, "wrong-secret-value-123456")).status,
  ).toBe(401);
  expect(await db.whatsAppWebhook.count()).toBe(before);
  const p = phone();
  const foreign = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: "another-number" },
              messages: [
                {
                  from: p,
                  id: "wamid.x" + randomUUID(),
                  timestamp: "1",
                  type: "text",
                  text: { body: "hi" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  expect(
    (await receiveWhatsAppWebhook(foreign, metaSign(foreign, appSecret))).body,
  ).toMatchObject({ ignored: 1, messages: 0 });
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: PHONE_ID },
              messages: [
                {
                  from: p,
                  id: "wamid.d" + randomUUID(),
                  timestamp: "1",
                  type: "text",
                  text: { body: "hello" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  expect(
    (await receiveWhatsAppWebhook(raw, metaSign(raw, appSecret))).body,
  ).toMatchObject({ messages: 1 });
  expect(
    (await receiveWhatsAppWebhook(raw, metaSign(raw, appSecret))).body,
  ).toMatchObject({ duplicate: true });
  const unknown = await db.whatsAppMessage.findFirstOrThrow({
    where: { phone: p },
  });
  expect(unknown.customerId).toBeNull();
  expect(unknown.matchNote).toBe("Unknown sender");
});

it("WA-08/11 duplicate prevention under concurrency and ordered delivery-status updates", async () => {
  const x = await customerFlow();
  await consent(x.customerId, phone());
  const inv = await outbox("INVOICE_NOTIFICATION:" + x.invoiceId);
  const results = await Promise.all([
    sendNotification(inv.id),
    sendNotification(inv.id),
    sendNotification(inv.id),
  ]);
  expect(results.filter((r) => r.outcome === "SENT")).toHaveLength(1);
  expect(
    await db.notificationAttempt.count({
      where: { outboxId: inv.id, outcome: "SENT" },
    }),
  ).toBe(1);
  await processNotifications(50);
  expect(
    await db.notificationAttempt.count({
      where: { outboxId: inv.id, outcome: "SENT" },
    }),
  ).toBe(1);
  await db.$transaction(
    (tx) =>
      tx.$executeRaw`INSERT INTO "NotificationOutbox"(id,kind,"customerId","sourceType","sourceId","dedupeKey") VALUES (${randomUUID()},'INVOICE_NOTIFICATION',${x.customerId},'Invoice',${x.invoiceId},${"INVOICE_NOTIFICATION:" + x.invoiceId}) ON CONFLICT DO NOTHING`,
  );
  expect(
    await db.notificationOutbox.count({
      where: { dedupeKey: "INVOICE_NOTIFICATION:" + x.invoiceId },
    }),
  ).toBe(1);
  const wamid = (await sent(inv.id)).providerMessageId!;
  const st = (status: string, ts: number, errors?: unknown[]) =>
    webhook({
      statuses: [
        {
          id: wamid,
          status,
          timestamp: String(ts),
          recipient_id: "x",
          ...(errors ? { errors } : {}),
        },
      ],
    });
  await st("sent", 100);
  await st("read", 300);
  await st("delivered", 200);
  await st("delivered", 200);
  expect((await state(inv.id)).delivery).toBe("read");
  expect(
    await db.whatsAppMessageStatus.count({
      where: { providerMessageId: wamid },
    }),
  ).toBe(3);
});

it("WA-09/12 provider outage and rejections retry safely; unknown outcomes need acknowledgement", async () => {
  const x = await customerFlow();
  await consent(x.customerId, phone());
  const inv = await outbox("INVOICE_NOTIFICATION:" + x.invoiceId);
  process.env.MOCK_WHATSAPP_DOWN = "true";
  expect((await sendNotification(inv.id)).outcome).toBe("RETRY");
  const s1 = await db.notificationAttempt.findFirstOrThrow({
    where: { outboxId: inv.id, outcome: "RETRY" },
  });
  expect(s1.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
  for (let n = 2; n <= MAX_SEND_TRIES; n++) await sendNotification(inv.id);
  expect((await state(inv.id)).status).toBe("DEAD");
  delete process.env.MOCK_WHATSAPP_DOWN;
  await msg({ type: "retryNotification", outboxId: inv.id }, accountant);
  expect((await state(inv.id)).status).toBe("SENT");
  const y = await customerFlow();
  await consent(y.customerId, phone());
  const order = await db.salesOrder.findFirstOrThrow({
    where: { customerId: y.customerId },
  });
  const o = await outbox("ORDER_CONFIRMATION:" + order.id);
  process.env.MOCK_WHATSAPP_FAIL_CODE = "131026";
  expect((await sendNotification(o.id)).outcome).toBe("FAILED");
  expect((await state(o.id)).errorCode).toBe("131026");
  delete process.env.MOCK_WHATSAPP_FAIL_CODE;
  // A claim with no recorded outcome becomes UNKNOWN and is never resent automatically.
  const z = await outbox("INVOICE_NOTIFICATION:" + y.invoiceId);
  const t = await db.whatsAppTemplate.findFirstOrThrow({
    where: { kind: "INVOICE_NOTIFICATION" },
    orderBy: { version: "desc" },
  });
  const c = await db.$queryRaw<
    { phone: string }[]
  >`SELECT phone FROM "CurrentMessagingConsent" WHERE "customerId"=${y.customerId}`;
  await db.notificationAttempt.create({
    data: {
      id: randomUUID(),
      outboxId: z.id,
      attempt: 1,
      outcome: "SENDING",
      templateId: t.id,
      phone: c[0].phone,
      detail: "Simulated interrupted worker",
      createdAt: new Date(Date.now() - 11 * 60000),
    },
  });
  await processNotifications(5);
  expect((await state(z.id)).status).toBe("UNKNOWN");
  await expect(
    msg({ type: "retryNotification", outboxId: z.id }, accountant),
  ).rejects.toThrow(/duplicate risk/);
  await msg(
    {
      type: "retryNotification",
      outboxId: z.id,
      acknowledgeDuplicateRisk: true,
    },
    accountant,
  );
  expect((await state(z.id)).status).toBe("SENT");
});

it("WA-13 customer isolation: a notification never uses another customer's source data", async () => {
  const a = await customerFlow(),
    b = await customerFlow();
  const pa = phone();
  await consent(a.customerId, pa);
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "NotificationOutbox"(id,kind,"customerId","sourceType","sourceId","dedupeKey") VALUES (${id},'INVOICE_NOTIFICATION',${a.customerId},'Invoice',${b.invoiceId},${"TEST-ISOLATION:" + id})`;
  expect((await sendNotification(id)).outcome).toBe("FAILED");
  expect(
    await db.notificationAttempt.count({
      where: { outboxId: id, outcome: { in: ["SENDING", "SENT"] } },
    }),
  ).toBe(0);
  const own = await outbox("INVOICE_NOTIFICATION:" + a.invoiceId);
  await sendNotification(own.id);
  const s = await sent(own.id);
  const bName = (
    await db.customer.findUniqueOrThrow({ where: { id: b.customerId } })
  ).name;
  expect(s.phone).toBe(pa);
  expect(JSON.stringify(s.variables)).not.toContain(bName);
});
