import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture, owner, driver } from "../helpers/historical";
import { businessDate, D } from "../../src/lib/trading/math";
import { sign } from "../../src/lib/integrations/payments/provider";
import {
  executeGatewayCommand,
  processGatewayEvent,
  receiveWebhook,
} from "../../src/lib/integrations/payments/service";
import { readGateway } from "../../src/lib/integrations/payments/queries";
import {
  executeMessagingCommand,
  sendNotification,
} from "../../src/lib/integrations/whatsapp/service";
import { KINDS } from "../../src/lib/integrations/whatsapp/messages";
import { readReport } from "../../src/lib/reporting/service";
import { requireInvoiceReadyDelivery } from "../../src/lib/trading/billing-readiness";

// Phase 4C combined flow with mock payment and WhatsApp providers only.
const secret = "test-only-webhook-secret-" + randomUUID();
process.env.PAYMENT_PROVIDER = "mock";
process.env.RAZORPAY_WEBHOOK_SECRET = secret;
process.env.WHATSAPP_PROVIDER = "mock";
process.env.WHATSAPP_APP_SECRET = "test-only-app-secret-" + randomUUID();
process.env.WHATSAPP_VERIFY_TOKEN = "test-only-verify-token-123";
process.env.DOCUMENT_LINK_SECRET = "test-only-document-secret-" + randomUUID();
let accountant: string, bankId: string;
const evidence = "Synthetic combined-flow evidence";
beforeAll(async () => {
  await initFixture();
  accountant = (
    await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    })
  ).id;
  bankId = (
    await fin({
      type: "configureBank",
      label: "Combined flow bank",
      reference: randomUUID(),
      evidence,
    })
  ).id;
  for (const kind of KINDS)
    await executeMessagingCommand(owner, {
      requestId: randomUUID(),
      command: {
        type: "configureTemplate",
        kind,
        name: "skc_" + kind.toLowerCase(),
        language: "en",
        approval: "APPROVED",
        active: true,
        evidence: "Synthetic approved template (test only)",
      },
    });
});
afterEach(() => {
  delete process.env.MOCK_WHATSAPP_DOWN;
});
afterAll(() => db.$disconnect());

async function flow() {
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  const posted = await fin({ type: "postInvoice", id: draft.id });
  const phone =
    "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
  await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "setConsent",
      customerId: f.customer.id,
      status: "OPTED_IN",
      phone,
      evidence: "Customer agreed (synthetic)",
    },
  });
  return {
    customerId: f.customer.id,
    invoiceId: draft.id,
    number: posted.number,
    phone,
  };
}
async function capture(providerLinkId: string, amountPaise: number) {
  const payId = "pay_" + randomUUID().replaceAll("-", "").slice(0, 14);
  const raw = JSON.stringify({
    event: "payment_link.paid",
    payload: {
      payment_link: { entity: { id: providerLinkId, status: "paid" } },
      payment: {
        entity: {
          id: payId,
          amount: amountPaise,
          currency: "INR",
          status: "captured",
          method: "upi",
          fee: Math.round(amountPaise * 0.02),
          tax: Math.round((amountPaise * 0.02 * 18) / 118),
          created_at: Math.floor(Date.now() / 1000),
        },
      },
    },
    created_at: 1,
  });
  const headers = new Headers({
    "x-razorpay-signature": sign(raw, secret),
    "x-razorpay-event-id": "evt_" + randomUUID().replaceAll("-", ""),
  });
  const r = await receiveWebhook(raw, headers);
  const again = await receiveWebhook(raw, headers);
  return {
    payId,
    first: await processGatewayEvent(r.eventRowId!),
    duplicate: again.body.duplicate,
  };
}
const open = async (id: string) =>
  (
    await db.$queryRaw<
      { open: string }[]
    >`SELECT (total-credited-paid)::text open FROM "InvoiceBalances" WHERE id=${id}`
  )[0].open;
const ar = async (customerId: string) =>
  (
    await db.$queryRaw<
      { v: string }[]
    >`SELECT COALESCE(sum(debit-credit),0)::text v FROM "JournalLine" WHERE "accountCode"='AR' AND "customerId"=${customerId}`
  )[0].v;
async function sentVars(dedupeKey: string) {
  const o = await db.notificationOutbox.findUniqueOrThrow({
    where: { dedupeKey },
  });
  await sendNotification(o.id);
  return (
    await db.notificationAttempt.findFirstOrThrow({
      where: { outboxId: o.id, outcome: "SENT" },
    })
  ).variables as Record<string, string>;
}

it("P4C-01 order to invoice to cash plus verified gateway leaves 4000 with WhatsApp updates and dashboard totals", async () => {
  const before = (await readReport(owner, "dashboard", {})).summary as Record<
    string,
    string
  >;
  const x = await flow();
  expect(await open(x.invoiceId)).toBe("19000.00");
  expect(await ar(x.customerId)).toBe("19000.00");
  expect(await sentVars("INVOICE_NOTIFICATION:" + x.invoiceId)).toMatchObject({
    invoice_number: x.number,
    invoice_amount: "INR 19000.00",
  });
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
  )) as unknown as { payments: { id: string }[] };
  await fin(
    {
      type: "allocatePayment",
      paymentId: cash.payments[0].id,
      date: businessDate(),
      reason: "Cash against invoice",
      evidence,
      allocations: [{ invoiceId: x.invoiceId, amount: "10000" }],
    },
    driver,
  );
  const link = (await executeGatewayCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "createPaymentLink",
      customerId: x.customerId,
      invoiceId: x.invoiceId,
      amount: "5000",
      description: "Part payment " + x.number,
      bankAccountId: bankId,
    },
  })) as Record<string, string>;
  expect((await sentVars("PAYMENT_LINK:" + link.id)).payment_link).toBe(
    link.shortUrl,
  );
  const c = await capture(link.providerLinkId, 500000);
  expect(c.first.outcome).toBe("PROCESSED");
  expect(c.duplicate).toBe(true);
  expect(await open(x.invoiceId)).toBe("4000.00");
  expect(await ar(x.customerId)).toBe("4000.00");
  const payment = await db.payment.findUniqueOrThrow({
    where: { reference: "GW/" + c.payId },
  });
  expect(await sentVars("PAYMENT_CONFIRMATION:" + payment.id)).toMatchObject({
    amount: "INR 5000.00",
    invoice_reference: x.number,
    outstanding: "INR 4000.00",
  });
  // Accountant view: verified collection, settlement pending, then completed.
  const tx = (await readGateway(accountant, "transactions", {
    q: c.payId,
  })) as { ledgerStatus: string; settled: boolean; allocated: string }[];
  expect(tx[0]).toMatchObject({
    ledgerStatus: "VERIFIED",
    settled: false,
    allocated: "5000.00",
  });
  const preview = (await readGateway(accountant, "settlement-preview", {
    date: businessDate(),
  })) as {
    proposals: {
      settlementId: string;
      problems: string[];
      items: { entityId: string }[];
    }[];
  };
  const batch = preview.proposals.find((p) =>
    p.items.some((i) => i.entityId === c.payId),
  )!;
  expect(batch.problems).toEqual([]);
  await executeGatewayCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "postGatewaySettlement",
      date: businessDate(),
      providerSettlementId: batch.settlementId,
      bankAccountId: bankId,
      evidence: "Synthetic settlement statement",
    },
  });
  expect(
    (
      (await readGateway(accountant, "transactions", { q: c.payId })) as {
        settled: boolean;
      }[]
    )[0].settled,
  ).toBe(true);
  expect(await ar(x.customerId)).toBe("4000.00");
  // Owner dashboard: sales +19000, verified collections +15000 (10000 cash + 5000 gateway).
  const after = (await readReport(owner, "dashboard", {})).summary as Record<
    string,
    string
  >;
  expect(D(after.invoicedSales).minus(before.invoicedSales).toFixed(2)).toBe(
    "19000.00",
  );
  expect(
    D(after.verifiedCollections).minus(before.verifiedCollections).gte(15000),
  ).toBe(true);
  const [t] = await db.$queryRaw<
    { d: string; c: string }[]
  >`SELECT sum(debit)::text d,sum(credit)::text c FROM "JournalLine"`;
  expect(t.d).toBe(t.c);
});

it("P4C-02 WhatsApp outage never blocks or reverses a verified payment", async () => {
  const x = await flow();
  const link = (await executeGatewayCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "createPaymentLink",
      customerId: x.customerId,
      invoiceId: x.invoiceId,
      amount: "5000",
      description: "Outage test",
      bankAccountId: bankId,
    },
  })) as Record<string, string>;
  process.env.MOCK_WHATSAPP_DOWN = "true";
  const c = await capture(link.providerLinkId, 500000);
  expect(c.first.outcome).toBe("PROCESSED");
  const payment = await db.payment.findUniqueOrThrow({
    where: { reference: "GW/" + c.payId },
  });
  const o = await db.notificationOutbox.findUniqueOrThrow({
    where: { dedupeKey: "PAYMENT_CONFIRMATION:" + payment.id },
  });
  expect((await sendNotification(o.id)).outcome).toBe("RETRY");
  const [b] = await db.$queryRaw<
    { status: string }[]
  >`SELECT status FROM "PaymentBalances" WHERE id=${payment.id}`;
  expect(b.status).toBe("VERIFIED");
  expect(await open(x.invoiceId)).toBe("14000.00");
  // PaymentBalances reports REVERSED if any reversal exists; it stays VERIFIED.
  const [s] = await db.$queryRaw<
    { status: string; nextAttemptAt: Date }[]
  >`SELECT status,"nextAttemptAt" FROM "NotificationState" WHERE id=${o.id}`;
  expect(s.status).toBe("RETRY");
  expect(s.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
});

it("P4C-03 historical H01/H02 stay billing-blocked and cannot receive payment links", async () => {
  for (const id of ["cmvuw88as003dqk7gm4woazyz"]) {
    const d = await db.deliveryConfirmation.findUniqueOrThrow({
      where: { id },
    });
    expect(d.delivered.toFixed(3)).toBe("10.000");
    await expect(
      db.$transaction((tx) => requireInvoiceReadyDelivery(tx, id)),
    ).rejects.toThrow(/not invoice-ready/);
  }
  const x = await db.deliveryDiscrepancy.findUniqueOrThrow({
    where: { id: "cmvuw882z000zqk7gjocx2i14" },
  });
  await expect(
    db.$transaction((tx) => requireInvoiceReadyDelivery(tx, x.deliveryId)),
  ).rejects.toThrow(/not invoice-ready/);
  // No invoice exists for those deliveries, so no invoice-linked payment link is possible.
  const billed = await db.invoiceItem.count({
    where: { deliveryId: { in: ["cmvuw88as003dqk7gm4woazyz", x.deliveryId] } },
  });
  expect(billed).toBe(0);
});

it("P4C-04 Phase 3 safeguards hold for gateway records: no excess allocation, no manual verification, immutable history", async () => {
  const x = await flow();
  const link = (await executeGatewayCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "createPaymentLink",
      customerId: x.customerId,
      invoiceId: x.invoiceId,
      amount: "19000",
      description: "Full",
      bankAccountId: bankId,
    },
  })) as Record<string, string>;
  // Cash settles part of the invoice after the link was issued; the later capture must not over-allocate.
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
          denominations: [{ value: "500", count: 20 }],
        },
      ],
    },
    driver,
  )) as unknown as { payments: { id: string }[] };
  await fin(
    {
      type: "allocatePayment",
      paymentId: cash.payments[0].id,
      date: businessDate(),
      reason: "Cash",
      evidence,
      allocations: [{ invoiceId: x.invoiceId, amount: "10000" }],
    },
    driver,
  );
  const c = await capture(link.providerLinkId, 1900000);
  expect(c.first.detail).toMatch(
    /allocated INR 9000\.00; advance INR 10000\.00/,
  );
  expect(await open(x.invoiceId)).toBe("0.00");
  const payment = await db.payment.findUniqueOrThrow({
    where: { reference: "GW/" + c.payId },
  });
  await expect(
    fin(
      {
        type: "allocatePayment",
        paymentId: payment.id,
        date: businessDate(),
        reason: "Over",
        evidence,
        allocations: [{ invoiceId: x.invoiceId, amount: "1" }],
      },
      owner,
    ),
  ).rejects.toThrow();
  await expect(
    db.gatewayPayment.updateMany({
      where: { paymentId: payment.id },
      data: { fee: 0 },
    }),
  ).rejects.toThrow();
  await expect(
    db.paymentLink.deleteMany({ where: { id: link.id } }),
  ).rejects.toThrow();
  await expect(
    db.notificationOutbox.deleteMany({ where: { customerId: x.customerId } }),
  ).rejects.toThrow();
});
