import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture, owner, driver } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { sign, sha256 } from "../../src/lib/integrations/payments/provider";
import {
  executeGatewayCommand,
  processGatewayEvent,
  receiveWebhook,
  SYSTEM_GATEWAY_USER,
  MAX_EVENT_ATTEMPTS,
} from "../../src/lib/integrations/payments/service";
import { readGateway } from "../../src/lib/integrations/payments/queries";

// Mock provider only: these tests never contact Razorpay and never move money.
const secret = "test-only-webhook-secret-" + randomUUID();
process.env.PAYMENT_PROVIDER = "mock";
process.env.RAZORPAY_WEBHOOK_SECRET = secret;
let accountant: string, sales: string, bankId: string;
const evidence = "Synthetic gateway test evidence";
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
  bankId = (
    await fin({
      type: "configureBank",
      label: "Gateway settlement test bank",
      reference: randomUUID(),
      evidence,
    })
  ).id;
});
afterEach(() => {
  delete process.env.MOCK_PAYMENT_PROVIDER_DOWN;
});
afterAll(() => db.$disconnect());

const gw = (
  command: Record<string, unknown>,
  actor = accountant,
  requestId = randomUUID(),
) =>
  executeGatewayCommand(actor, { requestId, command }) as Promise<
    Record<string, string>
  >;
const mockLinkId = (requestId: string) =>
  "plink_mock" + sha256("SKC" + sha256(requestId).slice(0, 32)).slice(0, 14);
async function invoice() {
  const f = await sample();
  await f.recognise();
  const draft = await f.draft();
  await fin({ type: "postInvoice", id: draft.id });
  return { customerId: f.customer.id, invoiceId: draft.id };
}
const link = (
  customerId: string,
  amount: string,
  extra: Record<string, unknown> = {},
  requestId = randomUUID(),
) =>
  gw(
    {
      type: "createPaymentLink",
      customerId,
      amount,
      description: "Synthetic invoice payment",
      bankAccountId: bankId,
      ...extra,
    },
    accountant,
    requestId,
  );
async function hook(
  event: string,
  entities: Record<string, Record<string, unknown>>,
  eventId = "evt_" + randomUUID().replaceAll("-", ""),
) {
  const raw = JSON.stringify({
    entity: "event",
    event,
    contains: Object.keys(entities),
    payload: Object.fromEntries(
      Object.entries(entities).map(([k, v]) => [k, { entity: v }]),
    ),
    created_at: Math.floor(Date.now() / 1000),
  });
  const r = await receiveWebhook(
    raw,
    new Headers({
      "x-razorpay-signature": sign(raw, secret),
      "x-razorpay-event-id": eventId,
    }),
  );
  return {
    ...r,
    processed: r.eventRowId ? await processGatewayEvent(r.eventRowId) : null,
  };
}
const payEntity = (
  amountPaise: number,
  id = "pay_" + randomUUID().replaceAll("-", "").slice(0, 14),
  status = "captured",
) => ({
  id,
  entity: "payment",
  amount: amountPaise,
  currency: "INR",
  status,
  method: "upi",
  fee: Math.round(amountPaise * 0.02),
  tax: Math.round((amountPaise * 0.02 * 0.18) / 1.18),
  created_at: Math.floor(Date.now() / 1000),
  email: "customer@example.invalid",
  contact: "+919999999999",
  vpa: "customer@upi",
});
const paid = (
  providerLinkId: string,
  pay: Record<string, unknown>,
  partial = false,
) =>
  hook(partial ? "payment_link.partially_paid" : "payment_link.paid", {
    payment_link: {
      id: providerLinkId,
      entity: "payment_link",
      status: partial ? "partially_paid" : "paid",
    },
    payment: pay,
  });
async function outstanding(invoiceId: string) {
  const [b] = await db.$queryRaw<
    { open: string }[]
  >`SELECT (total-credited-paid)::text open FROM "InvoiceBalances" WHERE id=${invoiceId}`;
  return b.open;
}
async function payment(providerPaymentId: string) {
  return db.gatewayPayment.findMany({ where: { providerPaymentId } });
}

it("GW-01 creates a mock payment link tied to the customer's posted invoice", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "19000.00", { invoiceId: i.invoiceId });
  expect(l.status).toBe("CREATED");
  expect(l.provider).toBe("mock");
  expect(l.shortUrl).toMatch(/^https:\/\/mock-payments\.invalid\//);
  const row = await db.paymentLink.findUniqueOrThrow({ where: { id: l.id } });
  expect(row.customerId).toBe(i.customerId);
  expect(row.invoiceId).toBe(i.invoiceId);
  expect(row.amount.toFixed(2)).toBe("19000.00");
});

it("GW-02 rejects invalid amounts, wrong customer, duplicates and unauthorised roles", async () => {
  const i = await invoice(),
    other = await invoice();
  await expect(
    link(i.customerId, "0.50", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/Minimum/);
  await expect(
    link(i.customerId, "19000.01", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/outstanding/);
  await expect(
    link(i.customerId, "100.005", { invoiceId: i.invoiceId }),
  ).rejects.toThrow();
  await expect(
    link(other.customerId, "100", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/this customer/);
  await expect(
    link(i.customerId, "100", {
      invoiceId: i.invoiceId,
      acceptPartial: true,
      minPartial: "200",
    }),
  ).rejects.toThrow(/partial/);
  await expect(
    gw(
      {
        type: "createPaymentLink",
        customerId: i.customerId,
        amount: "100",
        description: "x sales",
        bankAccountId: bankId,
      },
      sales,
    ),
  ).rejects.toThrow(/Forbidden/);
  await expect(
    gw(
      {
        type: "createPaymentLink",
        customerId: i.customerId,
        amount: "100",
        description: "x driver",
        bankAccountId: bankId,
      },
      driver,
    ),
  ).rejects.toThrow(/Forbidden/);
  const key = randomUUID();
  const first = await link(
    i.customerId,
    "500",
    { invoiceId: i.invoiceId },
    key,
  );
  expect(
    await link(i.customerId, "500", { invoiceId: i.invoiceId }, key),
  ).toEqual(first);
  await expect(
    link(i.customerId, "500", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/already exists/);
  expect(
    await db.paymentLink.count({ where: { invoiceId: i.invoiceId } }),
  ).toBe(1);
});

it("GW-03 signature verification: valid accepted, invalid/missing rejected and nothing stored", async () => {
  const raw = JSON.stringify({ event: "payment.captured", payload: {} });
  const before = await db.gatewayEvent.count();
  expect(
    (
      await receiveWebhook(
        raw,
        new Headers({
          "x-razorpay-signature": sign(raw, "wrong-secret-value-123"),
          "x-razorpay-event-id": "evt_bad1",
        }),
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await receiveWebhook(
        raw,
        new Headers({ "x-razorpay-event-id": "evt_bad2" }),
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await receiveWebhook(
        raw + " ",
        new Headers({
          "x-razorpay-signature": sign(raw, secret),
          "x-razorpay-event-id": "evt_bad3",
        }),
      )
    ).status,
  ).toBe(401);
  expect(
    (
      await receiveWebhook(
        raw,
        new Headers({ "x-razorpay-signature": sign(raw, secret) }),
      )
    ).status,
  ).toBe(400);
  expect(await db.gatewayEvent.count()).toBe(before);
  const ok = await hook("payment.captured", { payment: payEntity(1000) });
  expect(ok.status).toBe(200);
  expect(ok.processed?.outcome).toBe("IGNORED");
  const stored = await db.gatewayEvent.findUniqueOrThrow({
    where: { id: ok.eventRowId },
  });
  expect(JSON.stringify(stored.payload)).not.toMatch(
    /customer@example|9999999999|customer@upi/,
  );
});

it("GW-04/05/13 partial payment, duplicate and repeated events post the ledger exactly once", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "9000", {
    invoiceId: i.invoiceId,
    acceptPartial: true,
    minPartial: "1000",
  });
  const pay = payEntity(500000);
  const eventId = "evt_" + randomUUID().replaceAll("-", "");
  const raw = JSON.stringify({
    event: "payment_link.partially_paid",
    payload: {
      payment_link: { entity: { id: l.providerLinkId } },
      payment: { entity: pay },
    },
    created_at: 1,
  });
  const headers = new Headers({
    "x-razorpay-signature": sign(raw, secret),
    "x-razorpay-event-id": eventId,
  });
  const first = await receiveWebhook(raw, headers);
  const second = await receiveWebhook(raw, headers);
  expect(second.body.duplicate).toBe(true);
  expect((await processGatewayEvent(first.eventRowId!)).outcome).toBe(
    "PROCESSED",
  );
  expect((await processGatewayEvent(first.eventRowId!)).outcome).toBe(
    "PROCESSED",
  );
  // A different provider event for the same capture is ignored.
  expect((await paid(l.providerLinkId, pay)).processed?.outcome).toBe(
    "IGNORED",
  );
  const g = await payment(pay.id);
  expect(g).toHaveLength(1);
  expect(await db.payment.count({ where: { reference: "GW/" + pay.id } })).toBe(
    1,
  );
  expect(await outstanding(i.invoiceId)).toBe("14000.00");
  const [s] = await db.$queryRaw<
    { status: string; paid: string }[]
  >`SELECT status,paid::text FROM "PaymentLinkState" WHERE id=${l.id}`;
  expect(s).toEqual({ status: "PARTIALLY_PAID", paid: "5000.00" });
});

it("GW-06 out-of-order events: capture before local link commit retries; expiry never undoes payment", async () => {
  const i = await invoice();
  const key = randomUUID();
  const early = await paid(mockLinkId(key), payEntity(100000));
  expect(early.processed?.outcome).toBe("FAILED");
  const l = await link(i.customerId, "1000", { invoiceId: i.invoiceId }, key);
  expect(l.providerLinkId).toBe(mockLinkId(key));
  expect((await processGatewayEvent(early.eventRowId!)).outcome).toBe(
    "PROCESSED",
  );
  await hook("payment_link.expired", {
    payment_link: { id: l.providerLinkId, status: "expired" },
  });
  const [s] = await db.$queryRaw<
    { status: string }[]
  >`SELECT status FROM "PaymentLinkState" WHERE id=${l.id}`;
  expect(s.status).toBe("PAID");
  expect(await outstanding(i.invoiceId)).toBe("18000.00");
});

it("GW-07 failed and uncaptured payments never post money", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "1000", { invoiceId: i.invoiceId });
  const refId = (
    await db.paymentLink.findUniqueOrThrow({ where: { id: l.id } })
  ).referenceId;
  const failed = await hook("payment.failed", {
    payment: {
      ...payEntity(100000, undefined, "failed"),
      notes: { skc_reference: refId },
      error_code: "BAD_REQUEST_ERROR",
    },
  });
  expect(failed.processed?.outcome).toBe("PROCESSED");
  const authorised = payEntity(100000, undefined, "authorized");
  expect((await paid(l.providerLinkId, authorised)).processed?.outcome).toBe(
    "IGNORED",
  );
  expect(await payment(authorised.id)).toHaveLength(0);
  expect(await outstanding(i.invoiceId)).toBe("19000.00");
  const events = await db.paymentLinkEvent.findMany({
    where: { linkId: l.id },
  });
  expect(events.map((e) => e.status)).toContain("PAYMENT_FAILED");
});

it("GW-08 Owner gateway refund reverses advance through clearing, never exceeding unallocated funds", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "3000");
  const pay = payEntity(300000);
  await paid(l.providerLinkId, pay);
  const g = (await payment(pay.id))[0];
  await expect(
    gw(
      {
        type: "refundGatewayPayment",
        gatewayPaymentId: g.id,
        amount: "100",
        reason: "Customer overpaid",
        evidence,
      },
      accountant,
    ),
  ).rejects.toThrow(/Forbidden/);
  await expect(
    gw(
      {
        type: "refundGatewayPayment",
        gatewayPaymentId: g.id,
        amount: "3000.01",
        reason: "Too much",
        evidence,
      },
      owner,
    ),
  ).rejects.toThrow(/exceeds/);
  const r = await gw(
    {
      type: "refundGatewayPayment",
      gatewayPaymentId: g.id,
      amount: "1000",
      reason: "Customer overpaid",
      evidence,
    },
    owner,
  );
  const lines = await db.journalLine.findMany({
    where: { entryId: r.journalId },
  });
  expect(
    lines
      .map((x) => [x.accountCode, x.debit.toFixed(2), x.credit.toFixed(2)])
      .sort(),
  ).toEqual([
    ["ADVANCE", "1000.00", "0.00"],
    ["GATEWAY_CLEARING", "0.00", "1000.00"],
  ]);
  expect(
    (
      await hook("refund.processed", {
        refund: { id: r.providerRefundId, amount: 100000, status: "processed" },
      })
    ).processed?.outcome,
  ).toBe("PROCESSED");
  expect(
    (
      await hook("refund.processed", {
        refund: { id: r.providerRefundId, amount: 100000, status: "processed" },
      })
    ).processed?.outcome,
  ).toBe("IGNORED");
  const [state] = await db.$queryRaw<
    { status: string }[]
  >`SELECT status FROM "GatewayRefundState" WHERE id=${r.id}`;
  expect(state.status).toBe("PROCESSED");
  await expect(
    gw(
      {
        type: "refundGatewayPayment",
        gatewayPaymentId: g.id,
        amount: "2000.01",
        reason: "Over",
        evidence,
      },
      owner,
    ),
  ).rejects.toThrow(/exceeds/);
});

it("GW-09/10 settlement reconciliation posts net bank, gateway fees and clears captures once", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "2000", { invoiceId: i.invoiceId });
  const pay = payEntity(200000);
  await paid(l.providerLinkId, pay);
  const today = businessDate();
  const preview = (await readGateway(accountant, "settlement-preview", {
    date: today,
  })) as {
    proposals: {
      settlementId: string;
      problems: string[];
      items: { entityId: string }[];
      net: string;
      fees: string;
    }[];
  };
  const p = preview.proposals.find((x) =>
    x.items.some((it) => it.entityId === pay.id),
  )!;
  expect(p.problems).toEqual([]);
  const bankBefore = await db.journalLine.aggregate({
    where: { accountCode: "BANK", bankAccountId: bankId },
    _sum: { debit: true },
  });
  const s = await gw({
    type: "postGatewaySettlement",
    date: today,
    providerSettlementId: p.settlementId,
    bankAccountId: bankId,
    evidence: "Synthetic settlement statement",
  });
  const lines = await db.journalLine.findMany({
    where: { entryId: s.journalId },
  });
  const byCode = Object.fromEntries(
    lines.map((x) => [x.accountCode, x.debit.minus(x.credit).toFixed(2)]),
  );
  expect(byCode.BANK).toBe(p.net);
  expect(byCode.GATEWAY_FEES).toBe(p.fees);
  expect(Number(byCode.GATEWAY_CLEARING)).toBeLessThan(0);
  const bankAfter = await db.journalLine.aggregate({
    where: { accountCode: "BANK", bankAccountId: bankId },
    _sum: { debit: true },
  });
  expect(
    Number(bankAfter._sum.debit ?? 0) - Number(bankBefore._sum.debit ?? 0),
  ).toBeCloseTo(Number(p.net), 2);
  await expect(
    gw({
      type: "postGatewaySettlement",
      date: today,
      providerSettlementId: p.settlementId,
      bankAccountId: bankId,
      evidence: "Duplicate attempt",
    }),
  ).rejects.toThrow();
  const settled = await db.$queryRaw<
    { settled: boolean }[]
  >`SELECT settled FROM "GatewayPaymentState" WHERE "providerPaymentId"=${pay.id}`;
  expect(settled[0].settled).toBe(true);
  // Settlement never changes customer receivables or creates revenue.
  expect(
    lines.some((x) => ["AR", "SALES", "ADVANCE"].includes(x.accountCode)),
  ).toBe(false);
  const recon = (await readGateway(accountant, "reconciliation", {})) as {
    difference: string;
  };
  expect(recon.difference).toBe("0.00");
});

it("GW-11 required flow: 19000 invoice, 10000 cash, 5000 verified gateway leaves 4000 outstanding", async () => {
  const i = await invoice();
  const cash = (await fin(
    {
      type: "recordPayment",
      customerId: i.customerId,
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
      allocations: [{ invoiceId: i.invoiceId, amount: "10000" }],
    },
    driver,
  );
  expect(await outstanding(i.invoiceId)).toBe("9000.00");
  const l = await link(i.customerId, "5000", { invoiceId: i.invoiceId });
  expect(await outstanding(i.invoiceId)).toBe("9000.00");
  await paid(l.providerLinkId, payEntity(500000));
  expect(await outstanding(i.invoiceId)).toBe("4000.00");
  const [t] = await db.$queryRaw<
    { d: string; c: string }[]
  >`SELECT sum(debit)::text d,sum(credit)::text c FROM "JournalLine"`;
  expect(t.d).toBe(t.c);
});

it("GW-12 concurrent deliveries of one capture produce a single ledger payment", async () => {
  const i = await invoice();
  const l = await link(i.customerId, "700", { invoiceId: i.invoiceId });
  const pay = payEntity(70000);
  const results = await Promise.all([
    paid(l.providerLinkId, pay),
    paid(l.providerLinkId, pay, true),
    paid(l.providerLinkId, pay),
  ]);
  expect(
    results.filter((r) => r.processed?.outcome === "PROCESSED"),
  ).toHaveLength(1);
  expect(await payment(pay.id)).toHaveLength(1);
  expect(await outstanding(i.invoiceId)).toBe("18300.00");
});

it("GW-14 failed events retry with backoff, become dead-letter and can be manually retried", async () => {
  const r = await paid("plink_unknownXYZ", payEntity(1000));
  expect(r.processed?.outcome).toBe("FAILED");
  for (let n = 2; n <= MAX_EVENT_ATTEMPTS; n++)
    await processGatewayEvent(r.eventRowId!);
  const [s] = await db.$queryRaw<
    { status: string; attempts: number }[]
  >`SELECT status,attempts FROM "GatewayEventState" WHERE id=${r.eventRowId}`;
  expect(s).toEqual({ status: "DEAD", attempts: MAX_EVENT_ATTEMPTS });
  expect((await processGatewayEvent(r.eventRowId!)).outcome).toBe("DEAD");
  const manual = await gw({
    type: "retryGatewayEvent",
    eventId: r.eventRowId!,
  });
  // A manual retry really reprocesses; still failing, it stays dead-lettered for staff.
  expect(manual.outcome).toBe("DEAD");
  expect(manual.repeated).toBeUndefined();
  expect(
    await db.gatewayEventAttempt.count({ where: { eventId: r.eventRowId } }),
  ).toBe(MAX_EVENT_ATTEMPTS + 1);
});

it("GW-15 gateway payments cannot be verified manually and system identity cannot log in", async () => {
  const i = await invoice();
  const p = (await fin(
    {
      type: "recordPayment",
      customerId: i.customerId,
      reference: randomUUID(),
      date: businessDate(),
      evidence,
      legs: [
        {
          method: "GATEWAY",
          amount: "100",
          bankAccountId: bankId,
          externalReference: "PAY_FAKE" + Date.now(),
          denominations: [],
        },
      ],
    },
    sales,
  )) as unknown as { payments: { id: string }[] };
  await expect(
    fin(
      {
        type: "verifyPayment",
        id: p.payments[0].id,
        status: "VERIFIED",
        date: businessDate(),
        reason: "Fake gateway success",
        evidence,
      },
      accountant,
    ),
  ).rejects.toThrow(/signed provider events/);
  await expect(
    db.account.create({
      data: {
        id: randomUUID(),
        accountId: SYSTEM_GATEWAY_USER,
        providerId: "credential",
        userId: SYSTEM_GATEWAY_USER,
        password: "x",
      },
    }),
  ).rejects.toThrow();
  await expect(readGateway(sales, "links", {})).rejects.toThrow(/Forbidden/);
  await expect(readGateway(driver, "status", {})).rejects.toThrow(/Forbidden/);
  await expect(
    executeGatewayCommand(SYSTEM_GATEWAY_USER, {
      requestId: randomUUID(),
      command: { type: "retryGatewayEvent", eventId: "x" },
    }),
  ).rejects.toThrow(/Unauthorised/);
});

it("GW-16 provider unavailability fails safely without storing a link", async () => {
  const i = await invoice();
  process.env.MOCK_PAYMENT_PROVIDER_DOWN = "true";
  await expect(
    link(i.customerId, "100", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/unavailable/);
  expect(
    await db.paymentLink.count({ where: { invoiceId: i.invoiceId } }),
  ).toBe(0);
  delete process.env.PAYMENT_PROVIDER;
  await expect(
    link(i.customerId, "100", { invoiceId: i.invoiceId }),
  ).rejects.toThrow(/GATEWAY_UNAVAILABLE/);
  process.env.PAYMENT_PROVIDER = "mock";
});
