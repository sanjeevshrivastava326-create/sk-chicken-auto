import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D, sum, businessDate } from "../../trading/math";
import { check, TradingError } from "../../trading/validation";
import { journal, lines } from "../../finance/posting";
import {
  gatewayStatus,
  paymentProvider,
  setMockRecon,
  webhookSecret,
} from "./config";
import {
  ProviderError,
  sha256,
  verifySignature,
  type ProviderLink,
  type ReconItem,
} from "./provider";
import {
  gatewayEnvelope,
  gatewayRoles,
  type GatewayCommand,
} from "./validation";
import { allow } from "../rate-limit";
import { enqueueGatewayNotification } from "../notify-hook";

export const SYSTEM_GATEWAY_USER = "system-payment-gateway";
export const MAX_EVENT_ATTEMPTS = 8;
type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown>;
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
export function toPaise(v: string | Prisma.Decimal) {
  const p = D(v).times(100);
  check(
    p.isInteger() && p.gt(0),
    "Amount must be a positive value in whole paise",
    422,
  );
  return p.toNumber();
}
export const fromPaise = (n: unknown) => {
  const v = Number(n);
  if (!Number.isSafeInteger(v) || v < 0)
    throw new TradingError("Provider amount is not whole paise", 422);
  return D(v).dividedBy(100);
};

// All gateway writes share the global trading/finance lock used by Phase 3.
function locked<T>(fn: (tx: Tx) => Promise<T>) {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`UPDATE "TradingLock" SET revision=revision+1 WHERE id='trading'`;
      return fn(tx);
    },
    {
      maxWait: 20000,
      timeout: 30000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    },
  );
}

// Offline settlement data for the mock provider: unsettled mock captures/refunds.
setMockRecon(async (date) => {
  const payments = await db.$queryRaw<
    Row[]
  >`SELECT "providerPaymentId",amount,fee,tax FROM "GatewayPaymentState" WHERE provider='mock' AND NOT settled AND "ledgerStatus"='VERIFIED' AND (("capturedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date<=${date}::date`;
  const refunds = await db.$queryRaw<
    Row[]
  >`SELECT r."providerRefundId",r.amount,g."providerPaymentId" FROM "GatewayRefundState" r JOIN "GatewayPayment" g ON g.id=r."gatewayPaymentId" WHERE r.provider='mock' AND r.status='PROCESSED' AND NOT r.reversed AND NOT EXISTS(SELECT 1 FROM "GatewaySettlementItem" i WHERE i."gatewayRefundId"=r.id)`;
  // One mock batch per distinct set of unsettled items, like a provider settlement ID.
  const ids = [
    ...payments.map((x) => String(x.providerPaymentId)),
    ...refunds.map((x) => String(x.providerRefundId)),
  ].sort();
  const settlementId = "setl_mock" + sha256(date + ids.join(",")).slice(0, 14);
  const p = (v: unknown) => D(String(v)).times(100).toNumber();
  return [
    ...payments.map<ReconItem>((x) => ({
      entityId: String(x.providerPaymentId),
      type: "payment",
      amountPaise: p(x.amount),
      feePaise: p(x.fee),
      taxPaise: p(x.tax),
      creditPaise: p(x.amount) - p(x.fee),
      debitPaise: 0,
      settled: true,
      settlementId,
      settlementUtr: "MOCKUTR" + date.replaceAll("-", ""),
      paymentId: null,
    })),
    ...refunds.map<ReconItem>((x) => ({
      entityId: String(x.providerRefundId),
      type: "refund",
      amountPaise: p(x.amount),
      feePaise: 0,
      taxPaise: 0,
      creditPaise: 0,
      debitPaise: p(x.amount),
      settled: true,
      settlementId,
      settlementUtr: "MOCKUTR" + date.replaceAll("-", ""),
      paymentId: String(x.providerPaymentId),
    })),
  ];
});

async function closedToday(tx: Tx | typeof db, date = businessDate()) {
  const r = await tx.$queryRaw<
    Row[]
  >`SELECT 1 FROM "ClosingState" WHERE status='CLOSED' AND date>=${date} LIMIT 1`;
  return r.length > 0;
}
async function invoiceBalance(tx: Tx | typeof db, id: string) {
  const [b] = await tx.$queryRaw<
    {
      id: string;
      customerId: string;
      status: string;
      reversed: boolean;
      total: Prisma.Decimal;
      credited: Prisma.Decimal;
      paid: Prisma.Decimal;
      number: string | null;
    }[]
  >`SELECT * FROM "InvoiceBalances" WHERE id=${id}`;
  return b ? { ...b, open: D(b.total).minus(b.credited).minus(b.paid) } : null;
}
async function customerOutstanding(tx: Tx | typeof db, customerId: string) {
  const [r] = await tx.$queryRaw<
    { open: Prisma.Decimal | null }[]
  >`SELECT sum(total-credited-paid) open FROM "InvoiceBalances" WHERE "customerId"=${customerId} AND status='POSTED' AND NOT reversed`;
  return D(r?.open ?? 0);
}

async function record(
  tx: Tx,
  requestId: string,
  actorId: string,
  hash: string,
  c: GatewayCommand,
  result: unknown,
) {
  const value = json(result);
  await tx.financialOperation.create({
    data: { requestId, actorId, hash, command: json(c), result: value },
  });
  await tx.auditLog.create({
    data: {
      actorId,
      action: c.type,
      entityType: "PaymentGateway",
      entityId: String((value as { id?: string }).id ?? requestId),
      requestId,
    },
  });
  return value;
}

export async function executeGatewayCommand(actorId: string, input: unknown) {
  const e = gatewayEnvelope.parse(input);
  const c = e.command;
  const hash = sha256(JSON.stringify(c));
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(actor?.active && actor.id !== SYSTEM_GATEWAY_USER, "Unauthorised", 401);
  check(gatewayRoles[c.type].includes(actor.role), "Forbidden", 403);
  const prior = await db.financialOperation.findUnique({
    where: { requestId: e.requestId },
  });
  if (prior) {
    check(
      prior.actorId === actorId && prior.hash === hash,
      "Idempotency key belongs to another operation",
    );
    return prior.result;
  }
  const done = (tx: Tx, result: unknown) =>
    record(tx, e.requestId, actorId, hash, c, result);
  switch (c.type) {
    case "createPaymentLink":
      return createLink(actor, c, e.requestId, done);
    case "cancelPaymentLink":
      return cancelLink(actor, c, done);
    case "refundGatewayPayment":
      return refund(actor, c, e.requestId, done);
    case "postGatewaySettlement":
      return settle(actor, c, e.requestId, done);
    case "retryGatewayEvent": {
      const r = await processGatewayEvent(c.eventId, {
        actorId: actor.id,
        manual: true,
      });
      return locked((tx) => done(tx, { id: c.eventId, ...r }));
    }
  }
}

type Done = (tx: Tx, result: unknown) => Promise<Prisma.InputJsonValue>;
type Actor = { id: string; role: string };

async function createLink(
  actor: Actor,
  c: Extract<GatewayCommand, { type: "createPaymentLink" }>,
  requestId: string,
  done: Done,
) {
  const provider = paymentProvider();
  check(
    allow("link:" + actor.id, 20),
    "Too many payment link requests; wait a minute",
    429,
  );
  const amount = D(c.amount);
  check(amount.gte(1), "Minimum payment link amount is INR 1.00", 422);
  toPaise(amount);
  if (c.acceptPartial)
    check(
      !!c.minPartial && D(c.minPartial).gte(1) && D(c.minPartial).lte(amount),
      "Minimum partial amount must be INR 1.00 to the link amount",
      422,
    );
  else
    check(
      !c.minPartial,
      "Minimum partial amount applies only to partial-payment links",
      422,
    );
  const validate = async (tx: Tx | typeof db) => {
    const customer = await tx.customer.findUnique({
      where: { id: c.customerId },
    });
    check(customer?.active, "Active customer required", 422);
    check(
      await tx.bankAccount.findUnique({ where: { id: c.bankAccountId } }),
      "Configured settlement bank account required",
      422,
    );
    const open = await tx.$queryRaw<
      Row[]
    >`SELECT id FROM "PaymentLinkState" WHERE "customerId"=${c.customerId} AND COALESCE("invoiceId",'')=${c.invoiceId ?? ""} AND status IN ('CREATED','PARTIALLY_PAID') AND "expiresAt">now()`;
    check(
      open.length === 0,
      c.invoiceId
        ? "An active payment link already exists for this invoice; cancel it first"
        : "An active balance link already exists for this customer; cancel it first",
      409,
    );
    if (c.invoiceId) {
      const b = await invoiceBalance(tx, c.invoiceId);
      check(
        b &&
          b.status === "POSTED" &&
          !b.reversed &&
          b.customerId === c.customerId,
        "Posted, active invoice of this customer required",
        422,
      );
      check(
        amount.lte(b.open),
        "Amount exceeds the invoice outstanding balance",
        422,
      );
    } else
      check(
        amount.lte(await customerOutstanding(tx, c.customerId)),
        "Amount exceeds the customer's outstanding posted invoices",
        422,
      );
    return customer;
  };
  const customer = await validate(db);
  const referenceId = "SKC" + sha256(requestId).slice(0, 32);
  const expireBy = Math.floor(Date.now() / 1000) + c.expiresInDays * 86400;
  const contact = (customer.whatsapp || customer.mobile || "").replace(
    /[\s-]/g,
    "",
  );
  let link: ProviderLink | null;
  try {
    link = await provider.createLink({
      referenceId,
      amountPaise: toPaise(amount),
      acceptPartial: c.acceptPartial,
      minPartialPaise: c.minPartial ? toPaise(c.minPartial) : undefined,
      expireBy,
      description: c.description,
      customer: {
        name: customer.name.slice(0, 100),
        ...(/^\+?\d{8,14}$/.test(contact) ? { contact } : {}),
      },
      notes: {
        skc_reference: referenceId,
        skc_customer: customer.code.slice(0, 200),
        ...(c.invoiceId ? { skc_invoice: c.invoiceId } : {}),
      },
      callbackUrl: process.env.PAYMENT_CALLBACK_URL || undefined,
    });
  } catch (err) {
    // A retried request may already have created this reference at the provider.
    link =
      err instanceof ProviderError && /reference/i.test(err.message)
        ? await provider.findLinkByReference(referenceId)
        : null;
    if (!link) throw err;
  }
  check(
    link.amountPaise === toPaise(amount) &&
      link.shortUrl.startsWith("https://"),
    "Provider returned a mismatched payment link",
    502,
  );
  try {
    return await locked(async (tx) => {
      await validate(tx);
      const id = randomUUID();
      const row = await tx.paymentLink.create({
        data: {
          id,
          provider: provider.name,
          mode: provider.mode,
          providerLinkId: link.id,
          referenceId,
          customerId: c.customerId,
          invoiceId: c.invoiceId,
          amount,
          currency: "INR",
          acceptPartial: c.acceptPartial,
          minPartial: c.minPartial,
          expiresAt: new Date((link.expireBy || expireBy) * 1000),
          shortUrl: link.shortUrl,
          description: c.description,
          creatorId: actor.id,
          bankAccountId: c.bankAccountId,
        },
      });
      await tx.paymentLinkEvent.create({
        data: {
          id: randomUUID(),
          linkId: id,
          status: "CREATED",
          source: "API",
          actorId: actor.id,
          detail: provider.mode + " link created",
        },
      });
      await enqueueGatewayNotification(tx, "PAYMENT_LINK", { linkId: id });
      return done(tx, { ...row, status: "CREATED" });
    });
  } catch (err) {
    const kept = await db.paymentLink.findUnique({
      where: {
        provider_providerLinkId: {
          provider: provider.name,
          providerLinkId: link.id,
        },
      },
    });
    if (!kept) await provider.cancelLink(link.id).catch(() => undefined);
    throw err;
  }
}

async function cancelLink(
  actor: Actor,
  c: Extract<GatewayCommand, { type: "cancelPaymentLink" }>,
  done: Done,
) {
  const [link] = await db.$queryRaw<
    { id: string; provider: string; providerLinkId: string; status: string }[]
  >`SELECT id,provider,"providerLinkId",status FROM "PaymentLinkState" WHERE id=${c.linkId}`;
  check(link, "Payment link not found", 404);
  // Razorpay cancels only links still in "created" state (no payment yet).
  check(
    link.status === "CREATED",
    "Only unpaid open payment links can be cancelled; partially paid links stay open until paid or expired",
    409,
  );
  const provider = paymentProvider();
  check(
    provider.name === link.provider,
    "Link belongs to a different provider configuration",
    422,
  );
  await provider.cancelLink(link.providerLinkId);
  return locked(async (tx) => {
    await tx.paymentLinkEvent.create({
      data: {
        id: randomUUID(),
        linkId: link.id,
        status: "CANCELLED",
        source: "STAFF",
        actorId: actor.id,
        detail: c.reason,
      },
    });
    return done(tx, { id: link.id, status: "CANCELLED" });
  });
}

async function refund(
  actor: Actor,
  c: Extract<GatewayCommand, { type: "refundGatewayPayment" }>,
  requestId: string,
  done: Done,
) {
  const provider = paymentProvider();
  const g = await db.gatewayPayment.findUnique({
    where: { id: c.gatewayPaymentId },
  });
  check(g, "Gateway payment not found", 404);
  check(
    g.provider === provider.name,
    "Payment belongs to a different provider configuration",
    422,
  );
  const amount = D(c.amount);
  toPaise(amount);
  const available = async (tx: Tx | typeof db) => {
    const [b] = await tx.$queryRaw<
      {
        status: string;
        amount: Prisma.Decimal;
        allocated: Prisma.Decimal;
        refunded: Prisma.Decimal;
      }[]
    >`SELECT status,amount,allocated,refunded FROM "PaymentBalances" WHERE id=${g.paymentId}`;
    check(
      b?.status === "VERIFIED",
      "Only verified gateway payments can be refunded",
      422,
    );
    check(
      D(b.amount).minus(b.allocated).minus(b.refunded).gte(amount),
      "Refund exceeds the unallocated verified amount; reverse invoice allocations first",
      422,
    );
  };
  await available(db);
  check(
    !(await closedToday(db)),
    "Today is closed; Owner must reopen closing before a refund is posted",
    409,
  );
  const r = await provider.refund(
    g.providerPaymentId,
    toPaise(amount),
    requestId,
    { skc_payment: g.paymentId },
  );
  check(
    r.amountPaise === toPaise(amount) && r.status !== "FAILED",
    "Provider did not accept the refund; nothing was posted",
    502,
  );
  try {
    return await locked(async (tx) => {
      await available(tx);
      const id = randomUUID();
      const j = await journal(
        tx,
        actor.id,
        requestId,
        "REFUND",
        id,
        businessDate(),
        c.reason,
        c.evidence,
      );
      await tx.paymentRefund.create({
        data: {
          id,
          paymentId: g.paymentId,
          amount,
          reference: "GWR/" + r.id,
          denominations: [],
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      const gr = await tx.gatewayRefund.create({
        data: {
          id: randomUUID(),
          provider: provider.name,
          providerRefundId: r.id,
          gatewayPaymentId: g.id,
          paymentRefundId: id,
          amount,
          requestKey: requestId,
        },
      });
      await tx.gatewayRefundEvent.create({
        data: {
          id: randomUUID(),
          refundId: gr.id,
          status: r.status,
          source: "API",
        },
      });
      return done(tx, {
        id: gr.id,
        providerRefundId: r.id,
        status: r.status,
        journalId: j.id,
      });
    });
  } catch (err) {
    // The provider refund exists; retrying the same request ID reuses it (provider idempotency).
    console.error(
      "Gateway refund accepted by provider but not posted; retry with the same request ID",
      r.id,
    );
    throw err;
  }
}

export type SettlementProposal = {
  settlementId: string;
  utr: string | null;
  payments: string;
  refunds: string;
  fees: string;
  tax: string;
  net: string;
  providerNet: string;
  items: {
    type: string;
    entityId: string;
    amount: string;
    fee: string;
    tax: string;
    matched: boolean;
  }[];
  posted: boolean;
  problems: string[];
};
export async function settlementProposals(
  date: string,
): Promise<SettlementProposal[]> {
  const provider = paymentProvider();
  const items = (await provider.settlementRecon(date)).filter(
    (i) => i.settled && i.settlementId,
  );
  const groups = new Map<string, ReconItem[]>();
  for (const i of items)
    groups.set(i.settlementId!, [...(groups.get(i.settlementId!) ?? []), i]);
  const out: SettlementProposal[] = [];
  for (const [id, group] of groups)
    out.push(await evaluate(db, provider.name, id, group));
  return out;
}
async function evaluate(
  tx: Tx | typeof db,
  provider: string,
  settlementId: string,
  group: ReconItem[],
): Promise<SettlementProposal> {
  const problems: string[] = [];
  const rows = [];
  for (const i of group) {
    let matched = false;
    if (i.type === "payment") {
      const g = await tx.gatewayPayment.findUnique({
        where: {
          provider_providerPaymentId: {
            provider,
            providerPaymentId: i.entityId,
          },
        },
      });
      matched = !!g && toPaise(g.amount) === i.amountPaise;
      if (i.creditPaise !== i.amountPaise - i.feePaise)
        problems.push(`Payment ${i.entityId}: credit is not amount less fee`);
    } else if (i.type === "refund") {
      const r = await tx.gatewayRefund.findUnique({
        where: {
          provider_providerRefundId: { provider, providerRefundId: i.entityId },
        },
      });
      matched = !!r && toPaise(r.amount) === i.amountPaise;
    } else
      problems.push(
        `${i.type} ${i.entityId} needs manual accountant reconciliation`,
      );
    if (!matched && ["payment", "refund"].includes(i.type))
      problems.push(
        `${i.type} ${i.entityId} not matched to a posted SK Chicken record`,
      );
    rows.push({
      type: i.type,
      entityId: i.entityId,
      amount: fromPaise(i.amountPaise).toFixed(2),
      fee: fromPaise(i.feePaise).toFixed(2),
      tax: fromPaise(i.taxPaise).toFixed(2),
      matched,
    });
  }
  const p = (f: (i: ReconItem) => number, t?: string) =>
    sum(group.filter((i) => !t || i.type === t).map((i) => fromPaise(f(i))));
  const payments = p((i) => i.amountPaise, "payment"),
    refunds = p((i) => i.amountPaise, "refund"),
    fees = p((i) => i.feePaise),
    tax = p((i) => i.taxPaise),
    net = payments.minus(refunds).minus(fees),
    providerNet = p((i) => i.creditPaise).minus(p((i) => i.debitPaise));
  if (!net.eq(providerNet))
    problems.push(
      "Provider credits/debits do not equal payments less refunds and fees",
    );
  if (!net.gt(0)) problems.push("Net settlement must be positive");
  const posted = !!(await tx.gatewaySettlement.findUnique({
    where: {
      provider_providerSettlementId: {
        provider,
        providerSettlementId: settlementId,
      },
    },
  }));
  const already = await tx.gatewaySettlementItem.findMany({
    where: { providerEntityId: { in: group.map((i) => i.entityId) } },
  });
  if (!posted && already.length)
    problems.push("Some items were already settled in another settlement");
  return {
    settlementId,
    utr: group[0]?.settlementUtr ?? null,
    payments: payments.toFixed(2),
    refunds: refunds.toFixed(2),
    fees: fees.toFixed(2),
    tax: tax.toFixed(2),
    net: net.toFixed(2),
    providerNet: providerNet.toFixed(2),
    items: rows,
    posted,
    problems,
  };
}

async function settle(
  actor: Actor,
  c: Extract<GatewayCommand, { type: "postGatewaySettlement" }>,
  requestId: string,
  done: Done,
) {
  const provider = paymentProvider();
  check(
    c.date <= businessDate(),
    "Future settlement dates are not permitted",
    422,
  );
  const group = (await provider.settlementRecon(c.date)).filter(
    (i) => i.settled && i.settlementId === c.providerSettlementId,
  );
  check(
    group.length > 0,
    "Settlement not found in provider reconciliation for that date",
    404,
  );
  return locked(async (tx) => {
    check(
      await tx.bankAccount.findUnique({ where: { id: c.bankAccountId } }),
      "Configured settlement bank account required",
      422,
    );
    const proposal = await evaluate(
      tx,
      provider.name,
      c.providerSettlementId,
      group,
    );
    check(!proposal.posted, "Settlement already posted", 409);
    check(
      proposal.problems.length === 0,
      "Settlement cannot be posted: " + proposal.problems.join("; "),
      422,
    );
    const id = randomUUID();
    const j = await journal(
      tx,
      actor.id,
      requestId,
      "GATEWAY_SETTLE",
      id,
      c.date,
      "Provider settlement " + c.providerSettlementId,
      c.evidence,
    );
    await tx.gatewaySettlement.create({
      data: {
        id,
        provider: provider.name,
        providerSettlementId: c.providerSettlementId,
        utr: proposal.utr,
        date: c.date,
        bankAccountId: c.bankAccountId,
        payments: proposal.payments,
        refunds: proposal.refunds,
        fees: proposal.fees,
        tax: proposal.tax,
        net: proposal.net,
        actorId: actor.id,
        evidence: c.evidence,
        journalId: j.id,
      },
    });
    for (const i of group) {
      const g =
        i.type === "payment"
          ? await tx.gatewayPayment.findUniqueOrThrow({
              where: {
                provider_providerPaymentId: {
                  provider: provider.name,
                  providerPaymentId: i.entityId,
                },
              },
            })
          : null;
      const r =
        i.type === "refund"
          ? await tx.gatewayRefund.findUniqueOrThrow({
              where: {
                provider_providerRefundId: {
                  provider: provider.name,
                  providerRefundId: i.entityId,
                },
              },
            })
          : null;
      await tx.gatewaySettlementItem.create({
        data: {
          id: randomUUID(),
          settlementId: id,
          entityType: i.type.toUpperCase(),
          providerEntityId: i.entityId,
          gatewayPaymentId: g?.id,
          gatewayRefundId: r?.id,
          amount: fromPaise(i.amountPaise),
          fee: fromPaise(i.feePaise),
          tax: fromPaise(i.taxPaise),
        },
      });
    }
    await lines(tx, j.id);
    return done(tx, {
      id,
      journalId: j.id,
      net: proposal.net,
      fees: proposal.fees,
    });
  });
}

// ---------- Webhooks ----------
const ENTITY_FIELDS = [
  "id",
  "entity",
  "amount",
  "amount_paid",
  "amount_due",
  "currency",
  "status",
  "method",
  "fee",
  "tax",
  "order_id",
  "payment_id",
  "reference_id",
  "created_at",
  "captured",
  "error_code",
  "error_reason",
  "utr",
];
// Keep only what accounting needs; contact, email, VPA and card details are discarded.
export function sanitizeEvent(body: Row) {
  const payload: Row = {};
  const source = (body.payload ?? {}) as Record<string, { entity?: Row }>;
  for (const key of [
    "payment_link",
    "payment",
    "refund",
    "order",
    "settlement",
  ]) {
    const e = source[key]?.entity;
    if (!e || typeof e !== "object") continue;
    const entity: Row = {};
    for (const f of ENTITY_FIELDS) if (f in e) entity[f] = e[f];
    const notes = e.notes as Row | undefined;
    if (notes && typeof notes === "object")
      entity.notes = Object.fromEntries(
        Object.entries(notes)
          .filter(([k, v]) => k.startsWith("skc_") && typeof v === "string")
          .map(([k, v]) => [k, String(v).slice(0, 256)]),
      );
    payload[key] = { entity };
  }
  return {
    event: String(body.event ?? ""),
    created_at: body.created_at ?? null,
    payload,
  };
}

export async function receiveWebhook(
  raw: string,
  headers: Headers,
): Promise<{ status: number; body: Row; eventRowId?: string }> {
  const status = gatewayStatus();
  if (status.provider === "disabled" || !status.webhookSecretConfigured)
    return { status: 503, body: { error: "Payment gateway not configured" } };
  if (
    !verifySignature(
      raw,
      headers.get("x-razorpay-signature") ?? "",
      webhookSecret(),
    )
  )
    return { status: 401, body: { error: "Invalid signature" } };
  const eventId = headers.get("x-razorpay-event-id") ?? "";
  if (!/^[A-Za-z0-9_.:-]{3,200}$/.test(eventId))
    return { status: 400, body: { error: "Missing event id" } };
  let body: Row;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "Invalid JSON" } };
  }
  const type = String(body.event ?? "");
  if (!/^[a-z_.]{3,100}$/.test(type))
    return { status: 400, body: { error: "Invalid event type" } };
  const id = randomUUID();
  const created = Number(body.created_at);
  try {
    await db.gatewayEvent.create({
      data: {
        id,
        provider: status.provider,
        eventId,
        eventType: type,
        bodyHash: sha256(raw),
        payload: json(sanitizeEvent(body)),
        providerCreatedAt:
          Number.isFinite(created) && created > 0
            ? new Date(created * 1000)
            : null,
      },
    });
  } catch (err) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    )
      return { status: 200, body: { received: true, duplicate: true } };
    throw err;
  }
  return { status: 200, body: { received: true }, eventRowId: id };
}

function safeError(err: unknown) {
  if (err instanceof TradingError || err instanceof ProviderError)
    return err.message.slice(0, 300);
  const m = err instanceof Error ? err.message : String(err);
  const db = /(?:ERROR:\s*|message:\s*")([^"\n]{3,200})/.exec(m);
  return (
    db?.[1] ?? (err instanceof Error ? err.name : "Processing failed")
  ).slice(0, 300);
}

export async function processGatewayEvent(
  eventRowId: string,
  opts: { actorId?: string; manual?: boolean } = {},
) {
  const ev = await db.gatewayEvent.findUnique({ where: { id: eventRowId } });
  check(ev, "Gateway event not found", 404);
  const actorId = opts.actorId ?? SYSTEM_GATEWAY_USER;
  try {
    return await locked(async (tx) => {
      const last = await tx.gatewayEventAttempt.findFirst({
        where: { eventId: ev.id },
        orderBy: { attempt: "desc" },
      });
      if (last && ["PROCESSED", "IGNORED"].includes(last.outcome))
        return { outcome: last.outcome, detail: last.detail, repeated: true };
      if (last?.outcome === "DEAD" && !opts.manual)
        return { outcome: "DEAD", detail: last.detail, repeated: true };
      const r = await applyEvent(tx, ev);
      await tx.gatewayEventAttempt.create({
        data: {
          id: randomUUID(),
          eventId: ev.id,
          attempt: (last?.attempt ?? 0) + 1,
          outcome: r.outcome,
          detail: r.detail.slice(0, 500),
          actorId,
        },
      });
      return r;
    });
  } catch (err) {
    const detail = safeError(err);
    return locked(async (tx) => {
      const last = await tx.gatewayEventAttempt.findFirst({
        where: { eventId: ev.id },
        orderBy: { attempt: "desc" },
      });
      if (last && ["PROCESSED", "IGNORED"].includes(last.outcome))
        return { outcome: last.outcome, detail: last.detail, repeated: true };
      const attempt = (last?.attempt ?? 0) + 1;
      const outcome = attempt >= MAX_EVENT_ATTEMPTS ? "DEAD" : "FAILED";
      await tx.gatewayEventAttempt.create({
        data: {
          id: randomUUID(),
          eventId: ev.id,
          attempt,
          outcome,
          detail,
          actorId,
          nextAttemptAt:
            outcome === "FAILED"
              ? new Date(Date.now() + Math.min(2 ** attempt, 360) * 60000)
              : null,
        },
      });
      return { outcome, detail };
    });
  }
}

type EventRow = {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  payload: Prisma.JsonValue;
};
async function applyEvent(
  tx: Tx,
  ev: EventRow,
): Promise<{ outcome: "PROCESSED" | "IGNORED"; detail: string }> {
  const payload = ((ev.payload as Row)?.payload ?? {}) as Record<
    string,
    { entity?: Row }
  >;
  const entity = (k: string) => payload[k]?.entity;
  const linkFor = async (providerLinkId: unknown) => {
    const l = await tx.paymentLink.findUnique({
      where: {
        provider_providerLinkId: {
          provider: ev.provider,
          providerLinkId: String(providerLinkId),
        },
      },
    });
    if (!l)
      throw new TradingError(
        "Unknown payment link " +
          String(providerLinkId).slice(0, 60) +
          "; will retry",
        409,
      );
    return l;
  };
  switch (ev.eventType) {
    case "payment_link.paid":
    case "payment_link.partially_paid": {
      const le = entity("payment_link"),
        pe = entity("payment");
      if (!le?.id || !pe?.id)
        throw new TradingError(
          "Payment link event missing link or payment entity",
          422,
        );
      const link = await linkFor(le.id);
      return capture(
        tx,
        ev,
        link,
        pe,
        ev.eventType === "payment_link.paid" ? "PAID" : "PARTIALLY_PAID",
      );
    }
    case "payment_link.expired":
    case "payment_link.cancelled": {
      const link = await linkFor(entity("payment_link")?.id);
      const status =
        ev.eventType === "payment_link.expired" ? "EXPIRED" : "CANCELLED";
      await tx.paymentLinkEvent.create({
        data: {
          id: randomUUID(),
          linkId: link.id,
          status,
          source: "WEBHOOK",
          providerEventId: ev.eventId,
          actorId: SYSTEM_GATEWAY_USER,
          detail: "Provider reported " + status.toLowerCase(),
        },
      });
      return { outcome: "PROCESSED", detail: "Link " + status.toLowerCase() };
    }
    case "payment.failed": {
      const pe = entity("payment");
      const ref = (pe?.notes as Row | undefined)?.skc_reference;
      const link =
        typeof ref === "string"
          ? await tx.paymentLink.findUnique({ where: { referenceId: ref } })
          : null;
      if (!link)
        return {
          outcome: "IGNORED",
          detail:
            "Failed payment not linked to a SK Chicken payment link; no accounting effect",
        };
      await tx.paymentLinkEvent.create({
        data: {
          id: randomUUID(),
          linkId: link.id,
          status: "PAYMENT_FAILED",
          source: "WEBHOOK",
          providerEventId: ev.eventId,
          actorId: SYSTEM_GATEWAY_USER,
          detail: String(pe?.error_reason ?? pe?.error_code ?? "failed").slice(
            0,
            200,
          ),
        },
      });
      return {
        outcome: "PROCESSED",
        detail: "Failed attempt recorded; no accounting effect",
      };
    }
    case "refund.processed":
    case "refund.failed": {
      const re = entity("refund");
      const r = await tx.gatewayRefund.findUnique({
        where: {
          provider_providerRefundId: {
            provider: ev.provider,
            providerRefundId: String(re?.id),
          },
        },
      });
      if (!r)
        throw new TradingError(
          "Unknown refund " +
            String(re?.id).slice(0, 60) +
            "; posting may still be in progress",
          409,
        );
      const status =
        ev.eventType === "refund.processed" ? "PROCESSED" : "FAILED";
      if (
        await tx.gatewayRefundEvent.findFirst({
          where: { refundId: r.id, status },
        })
      )
        return { outcome: "IGNORED", detail: "Refund status already recorded" };
      await tx.gatewayRefundEvent.create({
        data: {
          id: randomUUID(),
          refundId: r.id,
          status,
          source: "WEBHOOK",
          providerEventId: ev.eventId,
        },
      });
      return {
        outcome: "PROCESSED",
        detail:
          status === "FAILED"
            ? "Provider refund failed: Owner must review and reverse the refund posting"
            : "Refund processed by provider",
      };
    }
    default:
      return {
        outcome: "IGNORED",
        detail: "Event type not used for accounting (" + ev.eventType + ")",
      };
  }
}

async function capture(
  tx: Tx,
  ev: EventRow,
  link: {
    id: string;
    customerId: string;
    invoiceId: string | null;
    creatorId: string;
    bankAccountId: string;
  },
  pe: Row,
  linkStatus: string,
) {
  const payId = String(pe.id);
  if (!/^pay_[A-Za-z0-9_]{3,60}$/.test(payId))
    throw new TradingError("Invalid provider payment id", 422);
  if (pe.status !== "captured")
    return {
      outcome: "IGNORED" as const,
      detail:
        "Payment status " +
        String(pe.status) +
        ": pending or failed funds are never posted",
    };
  if (pe.currency !== "INR")
    throw new TradingError("Only INR captures are supported", 422);
  const amount = fromPaise(pe.amount);
  check(amount.gt(0), "Capture amount must be positive", 422);
  const existing = await tx.gatewayPayment.findUnique({
    where: {
      provider_providerPaymentId: {
        provider: ev.provider,
        providerPaymentId: payId,
      },
    },
  });
  if (existing)
    return {
      outcome: "IGNORED" as const,
      detail: "Capture already posted by an earlier event",
    };
  // The link requester is recorded as collector; if they are no longer active an active Owner is used.
  let collector = await tx.user.findFirst({
    where: { id: link.creatorId, active: true },
  });
  collector ??= await tx.user.findFirst({
    where: { role: "OWNER", active: true, id: { not: SYSTEM_GATEWAY_USER } },
    orderBy: { createdAt: "asc" },
  });
  check(collector, "No active collector available", 409);
  const today = businessDate();
  const paymentId = randomUUID(),
    decisionId = randomUUID();
  const fee = fromPaise(pe.fee ?? 0),
    tax = fromPaise(pe.tax ?? 0);
  await tx.payment.create({
    data: {
      id: paymentId,
      collectionId: randomUUID(),
      reference: "GW/" + payId,
      customerId: link.customerId,
      collectorId: collector.id,
      method: "GATEWAY",
      amount,
      date: today,
      bankAccountId: link.bankAccountId,
      externalReference: payId.toUpperCase(),
      evidence: "Signature-verified " + ev.provider + " event " + ev.eventId,
      denominations: [],
    },
  });
  const j = await journal(
    tx,
    SYSTEM_GATEWAY_USER,
    "gw:" + ev.provider + ":" + payId + ":verify",
    "PAYMENT",
    decisionId,
    today,
    "Signature-verified provider capture",
    "Provider event " + ev.eventId,
  );
  await tx.paymentDecision.create({
    data: {
      id: decisionId,
      paymentId,
      status: "VERIFIED",
      actorId: SYSTEM_GATEWAY_USER,
      reason: "Provider captured " + payId,
      evidence: "Gateway event " + ev.eventId,
      journalId: j.id,
    },
  });
  await lines(tx, j.id);
  const gp = await tx.gatewayPayment.create({
    data: {
      id: randomUUID(),
      provider: ev.provider,
      providerPaymentId: payId,
      linkId: link.id,
      paymentId,
      amount,
      fee,
      tax,
      method: String(pe.method ?? "unknown").slice(0, 40),
      capturedAt: new Date(
        Number(pe.created_at) > 0 ? Number(pe.created_at) * 1000 : Date.now(),
      ),
      eventId: ev.id,
    },
  });
  await tx.paymentLinkEvent.create({
    data: {
      id: randomUUID(),
      linkId: link.id,
      status: linkStatus,
      source: "WEBHOOK",
      providerEventId: ev.eventId,
      actorId: SYSTEM_GATEWAY_USER,
      detail: "Captured INR " + amount.toFixed(2),
    },
  });
  let allocated = D(0);
  let note = "";
  if (link.invoiceId) {
    const b = await invoiceBalance(tx, link.invoiceId);
    if (b && b.status === "POSTED" && !b.reversed && b.open.gt(0)) {
      allocated = Prisma.Decimal.min(amount, b.open);
      const allocId = randomUUID();
      const a = await journal(
        tx,
        SYSTEM_GATEWAY_USER,
        "gw:" + ev.provider + ":" + payId + ":alloc",
        "ALLOCATION",
        allocId,
        today,
        "Provider capture applied to payment-link invoice",
        "Gateway event " + ev.eventId,
      );
      await tx.paymentAllocation.create({
        data: {
          id: allocId,
          paymentId,
          invoiceId: link.invoiceId,
          amount: allocated,
          journalId: a.id,
        },
      });
      await lines(tx, a.id);
    } else note = "; invoice no longer open, kept as customer advance";
  }
  await tx.auditLog.create({
    data: {
      actorId: SYSTEM_GATEWAY_USER,
      action: "gatewayCapture",
      entityType: "Payment",
      entityId: paymentId,
      requestId: "gw:" + ev.provider + ":" + payId,
    },
  });
  await enqueueGatewayNotification(tx, "PAYMENT_CONFIRMED", {
    paymentId,
    gatewayPaymentId: gp.id,
  });
  return {
    outcome: "PROCESSED" as const,
    detail: `Captured INR ${amount.toFixed(2)}; allocated INR ${allocated.toFixed(2)}; advance INR ${amount.minus(allocated).toFixed(2)}${note}`,
  };
}

export async function processDueGatewayEvents(limit = 20) {
  const due = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "GatewayEventState" WHERE (status='FAILED' AND "nextAttemptAt"<=now()) OR (status='RECEIVED' AND "receivedAt"<now()-interval '30 seconds') ORDER BY "receivedAt" LIMIT ${limit}`;
  const results = [];
  for (const d of due)
    results.push({ id: d.id, ...(await processGatewayEvent(d.id)) });
  return results;
}
