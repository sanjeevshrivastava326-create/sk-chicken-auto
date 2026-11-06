import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { fin, sample } from "../helpers/finance";
let accountant: string;
const evidence = "Synthetic independent cash count and bank evidence";
beforeAll(async () => {
  await initFixture();
  accountant = (
    await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    })
  ).id;
});
afterAll(() => db.$disconnect());
async function day() {
  const n = await db.closingSession.count();
  const d = new Date("2020-01-01T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n * 3 + 3);
  return d.toISOString().slice(0, 10);
}
const review = (
  date: string,
  seq: number,
  action: "REVIEW" | "CLOSED" | "REOPENED",
  actor = accountant,
  key = randomUUID(),
) =>
  fin(
    {
      type: "closingAction",
      date,
      expectedSequence: seq,
      action,
      acknowledgeWarnings: true,
      reason: "Independent closing review",
      evidence,
    },
    actor,
    key,
  );
it("CLOSE-01 5000 opening +25000 cash -2000 expense -15000 deposit =13000; 12800 count requires Owner", async () => {
  const date = await day(),
    previous = new Date(date + "T00:00:00Z");
  previous.setUTCDate(previous.getUTCDate() - 1);
  const employee = await db.user.create({
    data: {
      id: randomUUID(),
      name: "Synthetic closing cashier",
      email: randomUUID() + "@test.invalid",
      role: "ACCOUNTANT",
      active: true,
      emailVerified: true,
    },
  });
  const f = await sample();
  for (const [amount, when] of [
    ["5000", previous.toISOString().slice(0, 10)],
    ["25000", date],
  ])
    await fin(
      {
        type: "recordPayment",
        customerId: f.customer.id,
        reference: randomUUID(),
        date: when,
        evidence,
        legs: [
          {
            method: "CASH",
            amount,
            denominations: [{ value: "500", count: Number(amount) / 500 }],
          },
        ],
      },
      employee.id,
    );
  const e = await fin(
    {
      type: "draftExpense",
      reference: randomUUID(),
      categoryId: "expense-category-1",
      date,
      incurredAt: date + "T06:00:00Z",
      description: "Synthetic fuel",
      amount: "2000",
      source: "CASH",
      paidById: employee.id,
      evidence,
    },
    employee.id,
  );
  const expenseReference = (
    await db.expense.findUniqueOrThrow({ where: { id: e.id } })
  ).reference;
  const [pendingSnapshot] = await db.$queryRaw<
    { value: { blockers: { code: string; reference: string }[] } }[]
  >`SELECT closing_snapshot(${date}) value`;
  expect(
    pendingSnapshot.value.blockers.some(
      (b) => b.code === "EXPENSE" && b.reference === expenseReference,
    ),
  ).toBe(true);
  for (const [sequence, action] of [
    [0, "SUBMITTED"],
    [1, "APPROVED"],
    [2, "POSTED"],
  ] as const)
    await fin(
      {
        type: "expenseAction",
        id: e.id,
        expectedSequence: sequence,
        action,
        reason: "Synthetic approved fuel",
        evidence,
      },
      action === "SUBMITTED" ? employee.id : owner,
    );
  const [approvedSnapshot] = await db.$queryRaw<
    { value: { blockers: { code: string; reference: string }[] } }[]
  >`SELECT closing_snapshot(${date}) value`;
  expect(
    approvedSnapshot.value.blockers.some(
      (b) => b.code === "EXPENSE" && b.reference === expenseReference,
    ),
  ).toBe(false);
  const bank = await fin({
    type: "configureBank",
    label: "Closing test bank",
    reference: randomUUID(),
    evidence,
  });
  const deposit = await fin(
    {
      type: "submitCashTransfer",
      kind: "DEPOSIT",
      bankAccountId: bank.id,
      declared: "15000",
      denominations: [{ value: "500", count: 30 }],
      date,
      reference: randomUUID(),
      reason: "Synthetic actual deposit",
      evidence,
    },
    employee.id,
  );
  await fin({
    type: "reviewCashTransfer",
    id: deposit.id,
    expectedSequence: 0,
    decision: "COUNT",
    counted: "15000",
    denominations: [],
    date,
    reason: "Independent bank confirmation",
    evidence,
  });
  await fin({ type: "openClosing", date });
  const cash = await db.$queryRaw<
    {
      custodianId: string;
      opening: { toString(): string };
      expected: { toString(): string };
    }[]
  >`SELECT * FROM closing_cash(${date})`;
  expect(
    cash.find((c) => c.custodianId === employee.id)?.opening.toString(),
  ).toBe("5000");
  expect(
    cash.find((c) => c.custodianId === employee.id)?.expected.toString(),
  ).toBe("13000");
  const creditBefore = await db.journalLine.aggregate({
    where: { accountCode: "ADVANCE", customerId: f.customer.id },
    _sum: { credit: true },
  });
  const count = await fin({
    type: "countClosingCash",
    date,
    custodianId: employee.id,
    counted: "12800",
    denominations: [
      { value: "500", count: 25 },
      { value: "100", count: 3 },
    ],
    evidence,
  });
  await review(date, 0, "REVIEW");
  await expect(review(date, 1, "CLOSED")).rejects.toThrow();
  await expect(
    fin(
      {
        type: "resolveClosingCash",
        countId: count.id,
        reason: "Unsupported Driver approval",
        evidence,
      },
      driver,
    ),
  ).rejects.toThrow();
  const adjustment = await fin({
    type: "resolveClosingCash",
    countId: count.id,
    reason: "Owner accepts evidenced shortage into suspense, not writeoff",
    evidence,
  });
  expect(
    (
      await db.closingAdjustment.findUniqueOrThrow({
        where: { id: adjustment.id },
      })
    ).amount.toFixed(2),
  ).toBe("-200.00");
  await expect(
    fin({
      type: "resolveClosingCash",
      countId: count.id,
      reason: "Duplicate adjustment",
      evidence,
    }),
  ).rejects.toThrow();
  // Independently count other prior synthetic cashier balances; retain their existing amounts.
  for (const c of cash.filter((c) => c.custodianId !== employee.id)) {
    const amount = c.expected.toString();
    await fin({
      type: "countClosingCash",
      date,
      custodianId: c.custodianId,
      counted: amount,
      denominations: [{ value: "100", count: Number(amount) / 100 }],
      evidence,
    });
  }
  const key = randomUUID();
  await review(date, 1, "CLOSED", accountant, key);
  await review(date, 1, "CLOSED", accountant, key);
  expect(
    (
      await db.journalLine.aggregate({
        where: { accountCode: "ADVANCE", customerId: f.customer.id },
        _sum: { credit: true },
      })
    )._sum.credit?.toString(),
  ).toBe(creditBefore._sum.credit?.toString());
  await expect(
    fin(
      {
        type: "recordPayment",
        customerId: f.customer.id,
        reference: randomUUID(),
        date,
        evidence,
        legs: [
          {
            method: "CASH",
            amount: "500",
            denominations: [{ value: "500", count: 1 }],
          },
        ],
      },
      employee.id,
    ),
  ).rejects.toThrow();
  await expect(review(date, 2, "REOPENED", accountant)).rejects.toThrow();
  await review(date, 2, "REOPENED", owner);
  await review(date, 3, "REVIEW");
  await review(date, 4, "CLOSED");
  const events = await db.closingEvent.findMany({ where: { date } });
  expect(events).toHaveLength(5);
  await expect(
    db.closingEvent.updateMany({
      where: { date },
      data: { evidence: "silent edit" },
    }),
  ).rejects.toThrow();
});
it("CLOSE-02 stale and concurrent closing, independent count, excess detection", async () => {
  const date = await day();
  await fin({ type: "openClosing", date });
  await expect(fin({ type: "openClosing", date })).rejects.toThrow();
  const cash = await db.$queryRaw<
    { custodianId: string; expected: { toString(): string } }[]
  >`SELECT * FROM closing_cash(${date})`;
  for (const c of cash) {
    await expect(
      fin(
        {
          type: "countClosingCash",
          date,
          custodianId: c.custodianId,
          counted: c.expected.toString(),
          denominations: [],
          evidence,
        },
        c.custodianId,
      ),
    ).rejects.toThrow();
    await fin({
      type: "countClosingCash",
      date,
      custodianId: c.custodianId,
      counted: c.expected.toString(),
      denominations: [
        { value: "100", count: Number(c.expected.toString()) / 100 },
      ],
      evidence,
    });
  }
  await review(date, 0, "REVIEW");
  const results = await Promise.allSettled([
    review(date, 1, "CLOSED"),
    review(date, 1, "CLOSED"),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

it("CLOSE-03 excess remains a blocker until independent Owner approval; warning acknowledgement mandatory", async () => {
  const date = await day();
  await fin({ type: "openClosing", date });
  const cash = await db.$queryRaw<
    { custodianId: string; expected: { toString(): string } }[]
  >`SELECT * FROM closing_cash(${date})`;
  expect(cash.length).toBeGreaterThan(0);
  const first = cash[0],
    amount = String(Number(first.expected.toString()) + 100);
  const count = await fin({
    type: "countClosingCash",
    date,
    custodianId: first.custodianId,
    counted: amount,
    denominations: [{ value: "100", count: Number(amount) / 100 }],
    evidence,
  });
  await review(date, 0, "REVIEW");
  await expect(review(date, 1, "CLOSED")).rejects.toThrow();
  await fin({
    type: "resolveClosingCash",
    countId: count.id,
    reason: "Owner validates counted excess into suspense",
    evidence,
  });
  for (const c of cash.slice(1))
    await fin({
      type: "countClosingCash",
      date,
      custodianId: c.custodianId,
      counted: c.expected.toString(),
      denominations: [
        { value: "100", count: Number(c.expected.toString()) / 100 },
      ],
      evidence,
    });
  await expect(
    fin({
      type: "closingAction",
      date,
      expectedSequence: 1,
      action: "CLOSED",
      acknowledgeWarnings: false,
      reason: "Unacknowledged warnings",
      evidence,
    }),
  ).rejects.toThrow();
  await review(date, 1, "CLOSED");
});
