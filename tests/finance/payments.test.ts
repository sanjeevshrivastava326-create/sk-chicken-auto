import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { sample, fin } from "../helpers/finance";
import {
  initFixture,
  owner,
  driver,
  fixture,
  run,
} from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
import { readFinance } from "../../src/lib/finance/queries";
let accountant: string, sales: string;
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
});
afterAll(() => db.$disconnect());
const evidence = "Synthetic counted cash / bank statement reference";
async function bank() {
  return fin({
    type: "configureBank",
    label: "Test bank",
    reference: randomUUID(),
    evidence,
  });
}
async function invoice() {
  const f = await sample();
  await f.recognise();
  const i = await f.draft();
  await fin({ type: "postInvoice", id: i.id });
  return { ...f, invoice: i };
}
async function collect(
  customerId: string,
  amount = "10000",
  actor = driver,
  method: "CASH" | "UPI" | "BANK" | "GATEWAY" = "CASH",
  bankAccountId?: string,
  key = randomUUID(),
  reference = randomUUID(),
) {
  return (await fin(
    {
      type: "recordPayment",
      customerId,
      reference,
      date: businessDate(),
      evidence,
      legs: [
        {
          method,
          amount,
          bankAccountId,
          externalReference: bankAccountId ? reference : undefined,
          denominations:
            method === "CASH"
              ? [{ value: "500", count: Number(amount) / 500 }]
              : [],
        },
      ],
    },
    actor,
    key,
  )) as unknown as { id: string; payments: { id: string }[] };
}
const allocate = (
  paymentId: string,
  invoiceId: string,
  amount: string,
  actor = accountant,
) =>
  fin(
    {
      type: "allocatePayment",
      paymentId,
      date: businessDate(),
      reason: "Apply verified receipt",
      evidence,
      allocations: [{ invoiceId, amount }],
    },
    actor,
  );
it("PAY-01 required 19000 invoice: cash10000 plus pending UPI5000 leaves9000 until verified, then4000", async () => {
  const f = await invoice(),
    b = await bank();
  const cash = (await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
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
        {
          method: "UPI",
          amount: "5000",
          bankAccountId: b.id,
          externalReference: randomUUID(),
          denominations: [],
        },
      ],
    },
    driver,
  )) as unknown as { payments: { id: string }[] };
  await allocate(cash.payments[0].id, f.invoice.id, "10000");
  const read = async () =>
    (
      (await readFinance(owner, "invoices", { id: f.invoice.id })) as {
        outstanding: string;
        paid: string;
      }[]
    )[0];
  expect((await read()).outstanding).toBe("9000.00");
  await expect(
    allocate(cash.payments[1].id, f.invoice.id, "5000"),
  ).rejects.toThrow();
  await fin(
    {
      type: "verifyPayment",
      id: cash.payments[1].id,
      status: "VERIFIED",
      date: businessDate(),
      reason: "Matched bank statement independently",
      evidence,
    },
    accountant,
  );
  await allocate(cash.payments[1].id, f.invoice.id, "5000");
  expect((await read()).outstanding).toBe("4000.00");
  expect((await read()).paid).toBe("15000.00");
});
it("PAY-02 invalid note counts and mismatched declared cash reject atomically", async () => {
  const f = await invoice();
  for (const count of [-1, 1.2, 1])
    await expect(
      fin(
        {
          type: "recordPayment",
          customerId: f.customer.id,
          reference: randomUUID(),
          date: businessDate(),
          evidence,
          legs: [
            {
              method: "CASH",
              amount: "1000",
              denominations: [{ value: "500", count }],
            },
          ],
        },
        driver,
      ),
    ).rejects.toThrow();
  expect(await db.payment.count({ where: { customerId: f.customer.id } })).toBe(
    0,
  );
});
it("PAY-03 advance usage, multiple payments, over-allocation and same-customer guard", async () => {
  const f = await sample();
  const a = await collect(f.customer.id, "20000");
  await f.recognise();
  const i = await f.draft();
  await fin({ type: "postInvoice", id: i.id });
  await allocate(a.payments[0].id, i.id, "5000");
  await allocate(a.payments[0].id, i.id, "14000");
  await expect(allocate(a.payments[0].id, i.id, "1")).rejects.toThrow();
  const [b] = await db.$queryRaw<
    { allocated: string }[]
  >`SELECT allocated::text FROM "PaymentBalances" WHERE id=${a.payments[0].id}`;
  expect(b.allocated).toBe("19000.00");
  const other = await invoice();
  await expect(
    allocate(a.payments[0].id, other.invoice.id, "1000"),
  ).rejects.toThrow();
});
it("PAY-04 rejected digital payment and gateway placeholder never post money", async () => {
  const f = await invoice(),
    b = await bank();
  for (const method of ["BANK", "GATEWAY"] as const) {
    const p = await collect(f.customer.id, "5000", sales, method, b.id);
    if (method === "GATEWAY")
      await expect(
        fin(
          {
            type: "verifyPayment",
            id: p.payments[0].id,
            status: "VERIFIED",
            date: businessDate(),
            reason: "Not a real gateway event",
            evidence,
          },
          accountant,
        ),
      ).rejects.toThrow();
    await fin(
      {
        type: "verifyPayment",
        id: p.payments[0].id,
        status: "REJECTED",
        date: businessDate(),
        reason: "Bank reference not found",
        evidence,
      },
      accountant,
    );
    await expect(
      allocate(p.payments[0].id, f.invoice.id, "5000"),
    ).rejects.toThrow();
  }
});
it("PAY-05 duplicate reference and retry do not double-post cash", async () => {
  const f = await invoice(),
    key = randomUUID(),
    ref = randomUUID();
  const [a, b] = await Promise.all([
    collect(f.customer.id, "500", driver, "CASH", undefined, key, ref),
    collect(f.customer.id, "500", driver, "CASH", undefined, key, ref),
  ]);
  expect(a.id).toBe(b.id);
  await expect(
    collect(f.customer.id, "500", driver, "CASH", undefined, randomUUID(), ref),
  ).rejects.toThrow();
  expect(await db.payment.count({ where: { customerId: f.customer.id } })).toBe(
    1,
  );
});
it("PAY-06 reversal requires unallocation; refund only remaining advance; receipts immutable", async () => {
  const f = await invoice(),
    p = await collect(f.customer.id, "1000");
  const a = (await allocate(
    p.payments[0].id,
    f.invoice.id,
    "500",
  )) as unknown as { allocations: { journalId: string }[] };
  const d = await db.paymentDecision.findUniqueOrThrow({
    where: { paymentId: p.payments[0].id },
  });
  await expect(
    fin({
      type: "reverseJournal",
      id: d.journalId!,
      date: businessDate(),
      reason: "Cannot reverse allocated payment",
      evidence,
    }),
  ).rejects.toThrow();
  await fin({
    type: "reverseJournal",
    id: a.allocations[0].journalId,
    date: businessDate(),
    reason: "Release allocation",
    evidence,
  });
  await fin({
    type: "refundPayment",
    paymentId: p.payments[0].id,
    amount: "500",
    custodianId: driver,
    reference: randomUUID(),
    denominations: [{ value: "500", count: 1 }],
    date: businessDate(),
    reason: "Refund advance",
    evidence,
  });
  await expect(
    fin({
      type: "refundPayment",
      paymentId: p.payments[0].id,
      amount: "501",
      custodianId: driver,
      reference: randomUUID(),
      denominations: [{ value: "500", count: 1 }],
      date: businessDate(),
      reason: "Excess refund",
      evidence,
    }),
  ).rejects.toThrow();
  await expect(
    db.payment.update({
      where: { id: p.payments[0].id },
      data: { amount: "999" },
    }),
  ).rejects.toThrow();
  const p2 = await collect(f.customer.id, "500");
  const d2 = await db.paymentDecision.findUniqueOrThrow({
    where: { paymentId: p2.payments[0].id },
  });
  await fin({
    type: "reverseJournal",
    id: d2.journalId!,
    date: businessDate(),
    reason: "Duplicate receipt correction",
    evidence,
  });
});
it("PAY-07 verification permissions, own-customer driver restriction and concurrent decisions", async () => {
  const f = await invoice(),
    b = await bank(),
    p = await collect(f.customer.id, "500", driver, "UPI", b.id);
  const cmd = {
    type: "verifyPayment" as const,
    id: p.payments[0].id,
    status: "VERIFIED" as const,
    date: businessDate(),
    reason: "Bank match",
    evidence,
  };
  await expect(fin(cmd, driver)).rejects.toThrow("Forbidden");
  const results = await Promise.allSettled([
    fin(cmd, accountant),
    fin(cmd, owner),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const own = await collect(f.customer.id, "500", accountant, "BANK", b.id);
  await expect(
    fin({ ...cmd, id: own.payments[0].id }, accountant),
  ).rejects.toThrow("Independent");
  const unassigned = await fixture();
  await expect(collect(unassigned.customer.id)).rejects.toThrow();
});
it("PAY-08 allocation across two invoices, concurrent over-allocation and balanced journals", async () => {
  const f = await sample();
  await f.recognise();
  const a = await f.draft("250"),
    b = await f.draft("250");
  await fin({ type: "postInvoice", id: a.id });
  await fin({ type: "postInvoice", id: b.id });
  const p = await collect(f.customer.id, "10000");
  await fin(
    {
      type: "allocatePayment",
      paymentId: p.payments[0].id,
      date: businessDate(),
      reason: "Split receipt",
      evidence,
      allocations: [
        { invoiceId: a.id, amount: "5000" },
        { invoiceId: b.id, amount: "5000" },
      ],
    },
    accountant,
  );
  const p2 = await collect(f.customer.id, "5000");
  const r = await Promise.allSettled([
    allocate(p2.payments[0].id, a.id, "4500"),
    allocate(p2.payments[0].id, b.id, "4500"),
  ]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const bad =
    await db.$queryRaw`SELECT "entryId" FROM "JournalLine" GROUP BY "entryId" HAVING sum(debit-credit)<>0`;
  expect(bad).toEqual([]);
});

async function isolatedCustodian(role: "DRIVER" | "ACCOUNTANT" = "DRIVER") {
  const id = randomUUID();
  await db.user.create({
    data: { id, name: "Cash fixture " + id, email: id + "@cash.test", role },
  });
  const f = await fixture();
  if (role === "DRIVER") {
    await f.receive("1");
    const o = await f.order("1");
    const t = await run({
      type: "createTrip",
      driverId: id,
      vehicle: "TEST-CASH",
      plannedDate: businessDate(),
    });
    const d = await f.plan(t.id, o.items[0].id, "1");
    await run({ type: "confirmDispatch", id: d.id });
  }
  await collect(f.customer.id, "1000", id);
  return { id, customerId: f.customer.id };
}
const handover = (from: string, declared = "1000", key = randomUUID()) =>
  fin(
    {
      type: "submitCashTransfer",
      kind: "HANDOVER",
      toId: accountant,
      declared,
      denominations: [{ value: "500", count: Number(declared) / 500 }],
      date: businessDate(),
      reference: key,
      reason: "Transfer counted driver cash",
      evidence,
    },
    from,
    key,
  );
const countTransfer = (
  id: string,
  counted = "1000",
  actor = accountant,
  kind = "HANDOVER",
) =>
  fin(
    {
      type: "reviewCashTransfer",
      id,
      expectedSequence: 0,
      decision: "COUNT",
      counted,
      denominations:
        kind === "HANDOVER"
          ? [{ value: "500", count: Number(counted) / 500 }]
          : [],
      date: businessDate(),
      reason: "Independent actual count",
      evidence,
    },
    actor,
  );
async function held(id: string) {
  const [r] = await db.$queryRaw<
    { amount: string }[]
  >`SELECT COALESCE(sum(debit-credit),0)::text amount FROM "JournalLine" WHERE "custodianId"=${id}`;
  return r.amount;
}
it("PAY-09 assigned driver handover transfers exact custody with independent accountant count", async () => {
  const f = await isolatedCustodian();
  expect(await held(f.id)).toBe("1000.00");
  const t = await handover(f.id);
  await expect(countTransfer(t.id, "1000", f.id)).rejects.toThrow();
  await countTransfer(t.id);
  expect(await held(f.id)).toBe("0.00");
  expect(
    (await db.cashReview.findFirstOrThrow({ where: { transferId: t.id } }))
      .status,
  ).toBe("VERIFIED");
  await expect(countTransfer(t.id)).rejects.toThrow();
});
it("PAY-10 shortage stays pending until Owner approval and never reduces customer advance", async () => {
  const f = await isolatedCustodian(),
    t = await handover(f.id);
  await countTransfer(t.id, "500");
  expect(await held(f.id)).toBe("1000.00");
  const c = {
    type: "reviewCashTransfer" as const,
    id: t.id,
    expectedSequence: 1,
    decision: "APPROVE" as const,
    denominations: [],
    date: businessDate(),
    reason: "Approve shortage suspense with evidence",
    evidence,
  };
  await expect(fin(c, f.id)).rejects.toThrow();
  await expect(fin(c, accountant)).rejects.toThrow();
  await fin(c);
  expect(await held(f.id)).toBe("0.00");
  const p = await db.payment.findFirstOrThrow({
    where: { customerId: f.customerId },
  });
  const [b] = await db.$queryRaw<
    { amount: string }[]
  >`SELECT (amount-allocated-refunded)::text amount FROM "PaymentBalances" WHERE id=${p.id}`;
  expect(b.amount).toBe("1000.00");
});
it("PAY-11 excess retained separately and immutable verified counts reject edits", async () => {
  const f = await isolatedCustodian(),
    t = await handover(f.id);
  await countTransfer(t.id, "1500");
  const r = await fin({
    type: "reviewCashTransfer",
    id: t.id,
    expectedSequence: 1,
    decision: "APPROVE",
    denominations: [],
    date: businessDate(),
    reason: "Approve evidenced excess in suspense",
    evidence,
  });
  const review = await db.cashReview.findUniqueOrThrow({ where: { id: r.id } });
  const l = await db.journalLine.findFirstOrThrow({
    where: { entryId: review.journalId!, accountCode: "CASH_DIFF" },
  });
  expect(l.credit.toFixed(2)).toBe("500.00");
  await expect(
    db.cashReview.update({ where: { id: r.id }, data: { counted: 1000 } }),
  ).rejects.toThrow();
});
it("PAY-12 simultaneous handovers reserve custody once; cancellation and rejection preserve money", async () => {
  const f = await isolatedCustodian(),
    r = await Promise.allSettled([handover(f.id), handover(f.id)]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const t = (
    r.find((x) => x.status === "fulfilled") as PromiseFulfilledResult<{
      id: string;
    }>
  ).value;
  await fin(
    {
      type: "reviewCashTransfer",
      id: t.id,
      expectedSequence: 0,
      decision: "CANCEL",
      denominations: [],
      date: businessDate(),
      reason: "Cash not handed over",
      evidence,
    },
    f.id,
  );
  const t2 = await handover(f.id);
  await fin(
    {
      type: "reviewCashTransfer",
      id: t2.id,
      expectedSequence: 0,
      decision: "REJECT",
      denominations: [],
      date: businessDate(),
      reason: "Refused custody pending recount",
      evidence,
    },
    accountant,
  );
  expect(await held(f.id)).toBe("1000.00");
});
it("PAY-13 deposit transfers cash through pending bank without duplicate collection or revenue", async () => {
  const f = await isolatedCustodian("ACCOUNTANT"),
    b = await bank(),
    key = randomUUID();
  const cmd = {
    type: "submitCashTransfer" as const,
    kind: "DEPOSIT" as const,
    bankAccountId: b.id,
    declared: "1000",
    denominations: [{ value: "500", count: 2 }],
    date: businessDate(),
    reference: key,
    reason: "Cash bank deposit",
    evidence,
  };
  const before = await db.journalLine.aggregate({
    where: { accountCode: "SALES" },
    _sum: { credit: true },
  });
  const t = await fin(cmd, f.id, key);
  expect((await fin(cmd, f.id, key)).id).toBe(t.id);
  expect(await held(f.id)).toBe("0.00");
  await expect(countTransfer(t.id, "1000", f.id, "DEPOSIT")).rejects.toThrow();
  await countTransfer(t.id, "1000", owner, "DEPOSIT");
  const bankBalance = await db.journalLine.aggregate({
    where: { bankAccountId: b.id },
    _sum: { debit: true, credit: true },
  });
  expect(bankBalance._sum.debit?.toFixed(2)).toBe("1000.00");
  const after = await db.journalLine.aggregate({
    where: { accountCode: "SALES" },
    _sum: { credit: true },
  });
  expect(after._sum.credit?.toString()).toBe(before._sum.credit?.toString());
  await expect(fin(cmd, f.id)).rejects.toThrow();
});
it("PAY-14 rejected bank deposit retains pending funds; evidenced reversal restores cash", async () => {
  const f = await isolatedCustodian("ACCOUNTANT"),
    b = await bank();
  const t = await fin(
    {
      type: "submitCashTransfer",
      kind: "DEPOSIT",
      bankAccountId: b.id,
      declared: "1000",
      denominations: [{ value: "500", count: 2 }],
      date: businessDate(),
      reference: randomUUID(),
      reason: "Deposit test",
      evidence,
    },
    f.id,
  );
  await fin({
    type: "reviewCashTransfer",
    id: t.id,
    expectedSequence: 0,
    decision: "REJECT",
    denominations: [],
    date: businessDate(),
    reason: "Bank rejected; cash not yet returned",
    evidence,
  });
  expect(await held(f.id)).toBe("0.00");
  const transfer = await db.cashTransfer.findUniqueOrThrow({
    where: { id: t.id },
  });
  await fin({
    type: "reverseJournal",
    id: transfer.journalId!,
    date: businessDate(),
    reason: "Bank returned physical cash; Owner checked",
    evidence,
  });
  expect(await held(f.id)).toBe("1000.00");
});
it("PAY-15 direct DB malformed counts, overpaid credits and fabricated bank dimensions reject", async () => {
  await expect(
    db.$queryRaw`SELECT cash_count('[{"value":"500"}]'::jsonb)`,
  ).rejects.toThrow();
  const f = await invoice(),
    p = await collect(f.customer.id, "19000");
  await allocate(p.payments[0].id, f.invoice.id, "19000");
  await expect(
    fin({
      type: "creditInvoice",
      invoiceId: f.invoice.id,
      net: "1",
      date: businessDate(),
      reason: "Cannot over-credit paid invoice",
      evidence,
    }),
  ).rejects.toThrow();
  await expect(
    fin({
      type: "reverseJournal",
      id: (await db.invoice.findUniqueOrThrow({ where: { id: f.invoice.id } }))
        .journalId!,
      date: businessDate(),
      reason: "Cannot reverse allocated invoice",
      evidence,
    }),
  ).rejects.toThrow();
  const d = await db.paymentDecision.findUniqueOrThrow({
    where: { paymentId: p.payments[0].id },
  });
  const b = await bank();
  await expect(
    db.$transaction(async (tx) => {
      await tx.journalLine.create({
        data: {
          entryId: d.journalId!,
          accountCode: "BANK",
          bankAccountId: b.id,
          debit: "1",
          credit: "0",
        },
      });
      await tx.journalLine.create({
        data: {
          entryId: d.journalId!,
          accountCode: "ADVANCE",
          customerId: f.customer.id,
          debit: "0",
          credit: "1",
        },
      });
    }),
  ).rejects.toThrow();
});
it("PAY-16 driver may allocate own cash but cannot read or allocate others collections", async () => {
  const f = await invoice(),
    p = await collect(f.customer.id, "500");
  await allocate(p.payments[0].id, f.invoice.id, "500", driver);
  const other = await collect(f.customer.id, "500", sales);
  await expect(
    allocate(other.payments[0].id, f.invoice.id, "500", driver),
  ).rejects.toThrow("own");
});
it("PAY-17 custody reservation blocks refunds; concurrent approvals post once", async () => {
  const f = await isolatedCustodian(),
    t = await handover(f.id),
    p = await db.payment.findFirstOrThrow({
      where: { customerId: f.customerId },
    });
  await expect(
    fin({
      type: "refundPayment",
      paymentId: p.id,
      amount: "500",
      custodianId: f.id,
      reference: randomUUID(),
      denominations: [{ value: "500", count: 1 }],
      date: businessDate(),
      reason: "Cannot spend reserved cash",
      evidence,
    }),
  ).rejects.toThrow();
  await countTransfer(t.id, "500");
  const cmd = {
    type: "reviewCashTransfer" as const,
    id: t.id,
    expectedSequence: 1,
    decision: "APPROVE" as const,
    denominations: [],
    date: businessDate(),
    reason: "Owner approves supported variance",
    evidence,
  };
  const results = await Promise.allSettled([fin(cmd), fin(cmd)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await db.cashReview.count({
      where: { transferId: t.id, status: "VERIFIED" },
    }),
  ).toBe(1);
});

it("PAY-18 bank deposits cannot predate their cash funding", async () => {
  const f = await isolatedCustodian("ACCOUNTANT"),
    b = await bank();
  await expect(
    fin(
      {
        type: "submitCashTransfer",
        kind: "DEPOSIT",
        bankAccountId: b.id,
        declared: "500",
        denominations: [{ value: "500", count: 1 }],
        date: "2026-01-01",
        reference: randomUUID(),
        reason: "Backdated before cash existed",
        evidence,
      },
      f.id,
    ),
  ).rejects.toThrow();
  expect(await held(f.id)).toBe("1000.00");
  expect(await db.cashTransfer.count({ where: { fromId: f.id } })).toBe(0);
});
