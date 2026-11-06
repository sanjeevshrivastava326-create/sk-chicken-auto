import { beforeAll, afterAll, afterEach, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import { initFixture, owner, driver } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { sign } from "../../src/lib/integrations/payments/provider";
import { metaSign } from "../../src/lib/integrations/whatsapp/provider";
import {
  executeGatewayCommand,
  processGatewayEvent,
  receiveWebhook,
  settlementProposals,
} from "../../src/lib/integrations/payments/service";
import {
  executeMessagingCommand,
  receiveWhatsAppWebhook,
  sendNotification,
} from "../../src/lib/integrations/whatsapp/service";
import { readDocumentToken } from "../../src/lib/integrations/documents";
import { KINDS } from "../../src/lib/integrations/whatsapp/messages";

// SIMULATED PROVIDER CONTRACT TESTS. The real RazorpayProvider and MetaCloudProvider
// adapters run through the full service/database flow, but HTTP is answered by an
// in-test simulator built from the documented request/response shapes. Nothing is
// sent to Razorpay or Meta; this is NOT provider sandbox verification. All
// simulated provider IDs contain "SIM" so they cannot be mistaken for real ones.
const webhookSecret = "sim-webhook-secret-" + randomUUID();
const appSecret = "sim-app-secret-" + randomUUID();
const PHONE_ID = "100000000000001";
Object.assign(process.env, {
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_SIMULATEDKEY",
  RAZORPAY_KEY_SECRET: "simulated-secret",
  RAZORPAY_WEBHOOK_SECRET: webhookSecret,
  WHATSAPP_PROVIDER: "meta",
  WHATSAPP_MODE: "test",
  WHATSAPP_ACCESS_TOKEN: "simulated-meta-token",
  WHATSAPP_PHONE_NUMBER_ID: PHONE_ID,
  WHATSAPP_BUSINESS_ACCOUNT_ID: "100000000000002",
  WHATSAPP_APP_SECRET: appSecret,
  WHATSAPP_VERIFY_TOKEN: "sim-verify-token-1234",
  DOCUMENT_LINK_SECRET: "sim-document-secret-" + randomUUID(),
});
delete process.env.PAYMENT_LIVE_APPROVED;
delete process.env.WHATSAPP_LIVE_APPROVED;

type Call = {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown> | null;
};
const RUN = randomUUID().replaceAll("-", "").slice(0, 8);
const calls: Call[] = [];
const links = new Map<string, Record<string, unknown>>();
let recon: Record<string, unknown>[] = [];
let metaError: { status: number; code: number } | null = null;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const realFetch = globalThis.fetch;
function simulator(input: string | URL | Request, init?: RequestInit) {
  const url = String(input);
  if (
    !url.startsWith("https://api.razorpay.com/") &&
    !url.startsWith("https://graph.facebook.com/")
  )
    return realFetch(input, init);
  const call: Call = {
    method: init?.method ?? "GET",
    url,
    headers: (init?.headers ?? {}) as Record<string, string>,
    body: init?.body ? JSON.parse(String(init.body)) : null,
  };
  calls.push(call);
  const u = new URL(url);
  if (u.hostname === "graph.facebook.com") {
    if (metaError)
      return Promise.resolve(
        json(metaError.status, {
          error: {
            code: metaError.code,
            message: "Simulated Meta error " + metaError.code,
          },
        }),
      );
    return Promise.resolve(
      json(200, {
        messaging_product: "whatsapp",
        contacts: [{ input: call.body?.to, wa_id: call.body?.to }],
        messages: [{ id: "wamid.SIM" + randomUUID().replaceAll("-", "") }],
      }),
    );
  }
  if (call.method === "POST" && u.pathname === "/v1/payment_links") {
    const ref = String(call.body?.reference_id);
    if (links.has(ref))
      return Promise.resolve(
        json(400, {
          error: {
            code: "BAD_REQUEST_ERROR",
            description: "reference_id already exists",
          },
        }),
      );
    const link = {
      id: "plink_SIM" + randomUUID().replaceAll("-", "").slice(0, 10),
      short_url: "https://rzp.io/i/SIM" + ref.slice(-6),
      status: "created",
      amount: call.body?.amount,
      amount_paid: 0,
      reference_id: ref,
      expire_by: call.body?.expire_by,
    };
    links.set(ref, link);
    return Promise.resolve(json(200, link));
  }
  if (call.method === "GET" && u.pathname === "/v1/payment_links") {
    const l = links.get(u.searchParams.get("reference_id") ?? "");
    return Promise.resolve(json(200, { payment_links: l ? [l] : [] }));
  }
  const cancel = /^\/v1\/payment_links\/([^/]+)\/cancel$/.exec(u.pathname);
  if (call.method === "POST" && cancel) {
    const l = [...links.values()].find((x) => x.id === cancel[1]);
    if (!l || l.status !== "created")
      return Promise.resolve(
        json(400, {
          error: {
            code: "BAD_REQUEST_ERROR",
            description: "Payment link cannot be cancelled",
          },
        }),
      );
    l.status = "cancelled";
    return Promise.resolve(json(200, l));
  }
  const refund = /^\/v1\/payments\/([^/]+)\/refund$/.exec(u.pathname);
  if (call.method === "POST" && refund)
    return Promise.resolve(
      json(200, {
        id: "rfnd_SIM" + randomUUID().replaceAll("-", "").slice(0, 10),
        entity: "refund",
        amount: call.body?.amount,
        payment_id: refund[1],
        status: "pending",
      }),
    );
  if (call.method === "GET" && u.pathname === "/v1/settlements/recon/combined")
    return Promise.resolve(
      json(200, { entity: "collection", count: recon.length, items: recon }),
    );
  return Promise.resolve(
    json(404, {
      error: { code: "NOT_FOUND", description: "Simulator has no route" },
    }),
  );
}
let accountant: string, bankId: string;
const evidence = "Simulated provider contract test evidence";
beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(simulator));
  await initFixture();
  accountant = (
    await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    })
  ).id;
  bankId = (
    await fin({
      type: "configureBank",
      label: "Simulated settlement bank",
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
        evidence: "Simulated approved template (test only)",
      },
    });
});
afterEach(() => {
  metaError = null;
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await db.$disconnect();
});

async function invoice() {
  const f = await sample();
  await f.recognise();
  const d = await f.draft();
  const posted = await fin({ type: "postInvoice", id: d.id });
  return { customerId: f.customer.id, invoiceId: d.id, number: posted.number };
}
const gw = (
  command: Record<string, unknown>,
  actor = accountant,
  requestId = randomUUID(),
) =>
  executeGatewayCommand(actor, { requestId, command }) as Promise<
    Record<string, string>
  >;
async function rzpEvent(event: string, payload: Record<string, unknown>) {
  const raw = JSON.stringify({
    entity: "event",
    event,
    payload,
    created_at: Math.floor(Date.now() / 1000),
  });
  const r = await receiveWebhook(
    raw,
    new Headers({
      "x-razorpay-signature": sign(raw, webhookSecret),
      "x-razorpay-event-id": "evt_SIM" + randomUUID().replaceAll("-", ""),
    }),
  );
  return r.eventRowId ? processGatewayEvent(r.eventRowId) : r;
}
const paid = (linkId: string, amount: number, status = "paid") => {
  const id = "pay_SIM" + randomUUID().replaceAll("-", "").slice(0, 10);
  return rzpEvent(
    status === "paid" ? "payment_link.paid" : "payment_link.partially_paid",
    {
      payment_link: { entity: { id: linkId, status } },
      payment: {
        entity: {
          id,
          amount,
          currency: "INR",
          status: "captured",
          method: "card",
          fee: Math.round(amount * 0.0236),
          tax: Math.round((amount * 0.0236 * 18) / 118),
          created_at: Math.floor(Date.now() / 1000),
        },
      },
    },
  ).then((r) => ({ id, r }));
};
const open = async (id: string) =>
  (
    await db.$queryRaw<
      { open: string }[]
    >`SELECT (total-credited-paid)::text open FROM "InvoiceBalances" WHERE id=${id}`
  )[0].open;
const linkStatus = async (id: string) =>
  (
    await db.$queryRaw<
      { status: string }[]
    >`SELECT status FROM "PaymentLinkState" WHERE id=${id}`
  )[0].status;

it("SIM-01 Razorpay adapter: link request contract and recovery of a link created before a lost local commit", async () => {
  const x = await invoice();
  const requestId = randomUUID();
  // The provider already holds this reference (earlier attempt), so create returns a duplicate error.
  const ref =
    "SKC" +
    (await import("../../src/lib/integrations/payments/provider"))
      .sha256(requestId)
      .slice(0, 32);
  links.set(ref, {
    id: "plink_SIMrecovered" + RUN,
    short_url: "https://rzp.io/i/SIMrecov",
    status: "created",
    amount: 500000,
    amount_paid: 0,
    reference_id: ref,
    expire_by: Math.floor(Date.now() / 1000) + 86400,
  });
  const l = await gw(
    {
      type: "createPaymentLink",
      customerId: x.customerId,
      invoiceId: x.invoiceId,
      amount: "5000",
      acceptPartial: true,
      minPartial: "1000",
      description: "Invoice " + x.number,
      bankAccountId: bankId,
    },
    accountant,
    requestId,
  );
  expect(l.providerLinkId).toBe("plink_SIMrecovered" + RUN);
  expect(l.mode).toBe("test");
  const create = calls
    .filter((c) => c.method === "POST" && c.url.endsWith("/v1/payment_links"))
    .at(-1)!;
  expect(create.headers.Authorization).toBe(
    "Basic " +
      Buffer.from("rzp_test_SIMULATEDKEY:simulated-secret").toString("base64"),
  );
  expect(create.body).toMatchObject({
    amount: 500000,
    currency: "INR",
    accept_partial: true,
    first_min_partial_amount: 100000,
    reference_id: ref,
    notify: { sms: false, email: false },
    notes: { skc_reference: ref },
  });
  expect(
    calls.some(
      (c) => c.method === "GET" && c.url.includes("reference_id=" + ref),
    ),
  ).toBe(true);
});

it("SIM-02 cancellation only for unpaid links; a capture after cancellation is still posted", async () => {
  const x = await invoice();
  const a = await gw({
    type: "createPaymentLink",
    customerId: x.customerId,
    invoiceId: x.invoiceId,
    amount: "2000",
    acceptPartial: true,
    minPartial: "500",
    description: "Cancel test",
    bankAccountId: bankId,
  });
  await paid(a.providerLinkId, 50000, "partially_paid");
  expect(await linkStatus(a.id)).toBe("PARTIALLY_PAID");
  const before = calls.length;
  await expect(
    gw({
      type: "cancelPaymentLink",
      linkId: a.id,
      reason: "Customer will pay cash",
    }),
  ).rejects.toThrow(/unpaid/);
  expect(calls.length).toBe(before);
  const y = await invoice();
  const b = await gw({
    type: "createPaymentLink",
    customerId: y.customerId,
    invoiceId: y.invoiceId,
    amount: "1000",
    description: "Cancel test 2",
    bankAccountId: bankId,
  });
  await gw({
    type: "cancelPaymentLink",
    linkId: b.id,
    reason: "Customer will pay cash",
  });
  expect(calls.at(-1)!.url).toMatch(
    new RegExp("/v1/payment_links/" + b.providerLinkId + "/cancel$"),
  );
  expect(await linkStatus(b.id)).toBe("CANCELLED");
  // Money captured in a race with cancellation is real and must be recorded once.
  const late = await paid(b.providerLinkId, 100000);
  expect(late.r).toMatchObject({ outcome: "PROCESSED" });
  expect(await linkStatus(b.id)).toBe("PAID");
  expect(await open(y.invoiceId)).toBe("18000.00");
  // A late provider cancellation event never undoes the recorded payment.
  await rzpEvent("payment_link.cancelled", {
    payment_link: { entity: { id: b.providerLinkId, status: "cancelled" } },
  });
  expect(await linkStatus(b.id)).toBe("PAID");
  expect(await open(y.invoiceId)).toBe("18000.00");
});

it("SIM-03 refund contract, provider-failed refund, and Owner reversal restoring refundable funds", async () => {
  const x = await invoice();
  const l = await gw({
    type: "createPaymentLink",
    customerId: x.customerId,
    amount: "3000",
    description: "Advance test",
    bankAccountId: bankId,
  });
  const p = await paid(l.providerLinkId, 300000);
  const g = await db.gatewayPayment.findFirstOrThrow({
    where: { providerPaymentId: p.id },
  });
  const key = randomUUID();
  const r = await gw(
    {
      type: "refundGatewayPayment",
      gatewayPaymentId: g.id,
      amount: "1500",
      reason: "Customer cancelled order",
      evidence,
    },
    owner,
    key,
  );
  const call = calls.at(-1)!;
  expect(call.url).toBe(
    "https://api.razorpay.com/v1/payments/" + p.id + "/refund",
  );
  expect(call.headers["X-Refund-Idempotency"]).toBe(key);
  expect(call.body).toMatchObject({ amount: 150000, speed: "normal" });
  expect(r.status).toBe("PENDING");
  await expect(
    gw(
      {
        type: "refundGatewayPayment",
        gatewayPaymentId: g.id,
        amount: "1500.01",
        reason: "Over",
        evidence,
      },
      owner,
    ),
  ).rejects.toThrow(/exceeds/);
  expect(
    await rzpEvent("refund.failed", {
      refund: {
        entity: { id: r.providerRefundId, status: "failed", amount: 150000 },
      },
    }),
  ).toMatchObject({
    outcome: "PROCESSED",
    detail: expect.stringMatching(/Owner must review/),
  });
  const [s] = await db.$queryRaw<
    { status: string; reversed: boolean }[]
  >`SELECT status,reversed FROM "GatewayRefundState" WHERE id=${r.id}`;
  expect(s).toEqual({ status: "FAILED", reversed: false });
  await fin(
    {
      type: "reverseJournal",
      id: r.journalId,
      date: businessDate(),
      reason: "Provider refund failed",
      evidence: "Simulated refund.failed event",
    },
    owner,
  );
  const [after] = await db.$queryRaw<
    { reversed: boolean }[]
  >`SELECT reversed FROM "GatewayRefundState" WHERE id=${r.id}`;
  expect(after.reversed).toBe(true);
  const [b] = await db.$queryRaw<
    { refunded: string }[]
  >`SELECT refunded::text FROM "PaymentBalances" WHERE id=${g.paymentId}`;
  expect(Number(b.refunded)).toBe(0);
});

it("SIM-04 settlement recon contract: unmatched, adjustment and inconsistent items block posting; matched batch posts", async () => {
  const x = await invoice();
  const l = await gw({
    type: "createPaymentLink",
    customerId: x.customerId,
    invoiceId: x.invoiceId,
    amount: "4000",
    description: "Recon test",
    bankAccountId: bankId,
  });
  const p = await paid(l.providerLinkId, 400000);
  const g = await db.gatewayPayment.findFirstOrThrow({
    where: { providerPaymentId: p.id },
  });
  const fee = Math.round(Number(g.fee) * 100),
    tax = Math.round(Number(g.tax) * 100);
  const item = (o: Record<string, unknown>) => ({
    type: "payment",
    amount: 400000,
    fee,
    tax,
    credit: 400000 - fee,
    debit: 0,
    currency: "INR",
    settled: true,
    settlement_utr: "SIMUTR1",
    ...o,
  });
  recon = [
    item({ entity_id: p.id, settlement_id: "setl_SIMbad" + RUN }),
    item({
      entity_id: "pay_SIMunknown" + RUN,
      settlement_id: "setl_SIMbad" + RUN,
    }),
    {
      type: "adjustment",
      entity_id: "adj_SIM1" + RUN,
      amount: 100,
      fee: 0,
      tax: 0,
      credit: 0,
      debit: 100,
      settled: true,
      settlement_id: "setl_SIMbad" + RUN,
    },
  ];
  const bad = (await settlementProposals(businessDate())).find(
    (s) => s.settlementId === "setl_SIMbad" + RUN,
  )!;
  expect(bad.problems.join(" ")).toMatch(/pay_SIMunknown[0-9a-f]* not matched/);
  expect(bad.problems.join(" ")).toMatch(
    /adjustment adj_SIM1[0-9a-f]* needs manual accountant reconciliation/,
  );
  await expect(
    gw({
      type: "postGatewaySettlement",
      date: businessDate(),
      providerSettlementId: "setl_SIMbad" + RUN,
      bankAccountId: bankId,
      evidence,
    }),
  ).rejects.toThrow(/cannot be posted/);
  recon = [
    item({
      entity_id: p.id,
      settlement_id: "setl_SIMwrong" + RUN,
      credit: 400000,
    }),
  ];
  expect(
    (await settlementProposals(businessDate()))[0].problems.join(" "),
  ).toMatch(/credit is not amount less fee/);
  recon = [item({ entity_id: p.id, settlement_id: "setl_SIMgood" + RUN })];
  const ok = await gw({
    type: "postGatewaySettlement",
    date: businessDate(),
    providerSettlementId: "setl_SIMgood" + RUN,
    bankAccountId: bankId,
    evidence: "Simulated bank statement UTR SIMUTR1",
  });
  expect(ok.net).toBe(((400000 - fee) / 100).toFixed(2));
  expect(
    calls.some(
      (c) =>
        c.url.includes("/v1/settlements/recon/combined?year=") &&
        c.url.includes("&count=1000&skip=0"),
    ),
  ).toBe(true);
  recon = [];
});

it("SIM-05 Meta adapter: template send contract, permanent and throttling errors, statement link", async () => {
  const x = await invoice();
  const phone =
    "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
  await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "setConsent",
      customerId: x.customerId,
      status: "OPTED_IN",
      phone,
      evidence: "Customer agreed (simulated)",
    },
  });
  const inv = await db.notificationOutbox.findUniqueOrThrow({
    where: { dedupeKey: "INVOICE_NOTIFICATION:" + x.invoiceId },
  });
  expect((await sendNotification(inv.id)).outcome).toBe("SENT");
  const call = calls.at(-1)!;
  expect(call.url).toBe(
    "https://graph.facebook.com/v24.0/" + PHONE_ID + "/messages",
  );
  expect(call.headers.Authorization).toBe("Bearer simulated-meta-token");
  expect(call.body).toMatchObject({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: phone,
    type: "template",
    template: { name: "skc_invoice_notification", language: { code: "en" } },
  });
  const params = (
    call.body!.template as {
      components: { type: string; parameters: { text: string }[] }[];
    }
  ).components
    .find((c) => c.type === "body")!
    .parameters.map((p) => p.text);
  expect(params.slice(1, 3)).toEqual([x.number, "INR 19000.00"]);
  const order = await db.salesOrder.findFirstOrThrow({
    where: { customerId: x.customerId },
  });
  const o = await db.notificationOutbox.findUniqueOrThrow({
    where: { dedupeKey: "ORDER_CONFIRMATION:" + order.id },
  });
  metaError = { status: 400, code: 131026 };
  expect((await sendNotification(o.id)).outcome).toBe("FAILED");
  const d = await db.notificationOutbox.findFirstOrThrow({
    where: { customerId: x.customerId, sourceType: "Delivery" },
  });
  metaError = { status: 400, code: 130429 };
  expect((await sendNotification(d.id)).outcome).toBe("RETRY");
  metaError = null;
  const s = (await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: { type: "sendCustomerStatement", customerId: x.customerId },
  })) as { queued: boolean };
  expect(s.queued).toBe(true);
  const stmt = await db.notificationOutbox.findFirstOrThrow({
    where: { customerId: x.customerId, kind: "CUSTOMER_STATEMENT" },
  });
  await sendNotification(stmt.id);
  const v = (
    await db.notificationAttempt.findFirstOrThrow({
      where: { outboxId: stmt.id, outcome: "SENT" },
    })
  ).variables as Record<string, string>;
  expect(v).toMatchObject({ outstanding: "INR 19000.00", open_invoices: "1" });
  expect(
    readDocumentToken(new URL(v.statement_link).searchParams.get("token")!),
  ).toEqual({ kind: "stmt", id: x.customerId });
});

it("SIM-06 inbound Meta webhook: configured phone ID only; shared numbers stay unlinked and STOP opts out only consenting customers", async () => {
  const a = await invoice(),
    b = await invoice();
  const shared =
    "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
  await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "setConsent",
      customerId: a.customerId,
      status: "OPTED_IN",
      phone: shared,
      evidence: "Customer agreed (simulated)",
    },
  });
  await executeMessagingCommand(accountant, {
    requestId: randomUUID(),
    command: {
      type: "setConsent",
      customerId: b.customerId,
      status: "OPTED_OUT",
      phone: shared,
      evidence: "Customer declined (simulated)",
    },
  });
  const post = (phoneNumberId: string, body: string) => {
    const raw = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          id: "100000000000002",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: {
                  display_phone_number: "15550000000",
                  phone_number_id: phoneNumberId,
                },
                contacts: [{ wa_id: shared, profile: { name: "Shared" } }],
                messages: [
                  {
                    from: shared,
                    id: "wamid.SIMin" + randomUUID(),
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: "text",
                    text: { body },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    return receiveWhatsAppWebhook(raw, metaSign(raw, appSecret));
  };
  expect((await post("999999999999999", "STOP")).body).toMatchObject({
    ignored: 1,
    optOuts: 0,
  });
  expect((await post(PHONE_ID, "Need 50 kg tomorrow")).body).toMatchObject({
    messages: 1,
  });
  const m = await db.whatsAppMessage.findFirstOrThrow({
    where: { phone: shared, body: "Need 50 kg tomorrow" },
  });
  expect(m.customerId).toBeNull();
  expect(m.matchNote).toMatch(/Multiple customers/);
  expect((await post(PHONE_ID, "stop")).body).toMatchObject({ optOuts: 1 });
  const states = await db.$queryRaw<
    { customerId: string; status: string }[]
  >`SELECT "customerId",status FROM "CurrentMessagingConsent" WHERE "customerId" IN (${a.customerId},${b.customerId})`;
  expect(
    Object.fromEntries(states.map((s) => [s.customerId, s.status])),
  ).toEqual({ [a.customerId]: "OPTED_OUT", [b.customerId]: "OPTED_OUT" });
  void driver;
});
