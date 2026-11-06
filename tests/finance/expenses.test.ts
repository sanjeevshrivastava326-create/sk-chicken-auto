import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { fin, sample } from "../helpers/finance";
import { initFixture, owner, driver } from "../helpers/historical";
import { businessDate } from "../../src/lib/trading/math";
let accountant: string;
beforeAll(async () => {
  await initFixture();
  accountant = (
    await db.user.findUniqueOrThrow({
      where: { email: "accountant@skchicken.local" },
    })
  ).id;
});
afterAll(() => db.$disconnect());
const evidence = "Synthetic expense receipt reference";
async function draft(source: "PERSONAL" | "CASH" = "PERSONAL", amount = "250") {
  return fin(
    {
      type: "draftExpense",
      reference: randomUUID(),
      categoryId: "expense-category-4",
      date: businessDate(),
      incurredAt: new Date().toISOString(),
      description: "Driver meal synthetic",
      amount,
      source,
      paidById: driver,
      evidence,
    },
    driver,
  );
}
async function action(
  id: string,
  sequence: number,
  act: "SUBMITTED" | "APPROVED" | "REJECTED" | "POSTED",
  actor = owner,
) {
  return fin(
    {
      type: "expenseAction",
      id,
      expectedSequence: sequence,
      action: act,
      reason: "Synthetic expense workflow",
      evidence,
    },
    actor,
  );
}
async function posted(
  source: "PERSONAL" | "CASH" = "PERSONAL",
  amount = "250",
) {
  const e = await draft(source, amount);
  await action(e.id, 0, "SUBMITTED", driver);
  await action(e.id, 1, "APPROVED");
  await action(e.id, 2, "POSTED", accountant);
  return e;
}
async function fund(actor = accountant, amount = "500") {
  const f = await sample();
  await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: businessDate(),
      evidence,
      legs: [
        {
          method: "CASH",
          amount,
          denominations: [{ value: "500", count: Number(amount) / 500 }],
        },
      ],
    },
    actor,
  );
  return f;
}
it("EXP-01 drafts, edits, submission, independent approval and source posting", async () => {
  const e = await draft();
  await fin(
    {
      type: "draftExpense",
      id: e.id,
      expectedVersion: 1,
      reference: (await db.expense.findUniqueOrThrow({ where: { id: e.id } }))
        .reference,
      categoryId: "expense-category-4",
      date: businessDate(),
      incurredAt: new Date().toISOString(),
      description: "Amended meal",
      amount: "300",
      source: "PERSONAL",
      paidById: driver,
      evidence,
    },
    driver,
  );
  expect(await db.expenseRevision.count({ where: { expenseId: e.id } })).toBe(
    2,
  );
  await action(e.id, 0, "SUBMITTED", driver);
  await expect(action(e.id, 1, "APPROVED", driver)).rejects.toThrow();
  await expect(action(e.id, 1, "APPROVED", accountant)).rejects.toThrow();
  await action(e.id, 1, "APPROVED");
  const event = await action(e.id, 2, "POSTED", accountant);
  const lines = await db.journalLine.findMany({
    where: { entryId: event.journalId as string },
  });
  expect(lines.find((l) => l.accountCode === "OPEX")?.debit.toFixed(2)).toBe(
    "300.00",
  );
  expect(lines.find((l) => l.accountCode === "EMP_PAYABLE")?.employeeId).toBe(
    driver,
  );
  await expect(action(e.id, 3, "POSTED")).rejects.toThrow();
});
it("EXP-02 business cash expense reduces custody, never customer credit", async () => {
  await fund(driver, "2000");
  const before = await db.journalLine.aggregate({
    where: { accountCode: "CASH", custodianId: driver },
    _sum: { debit: true, credit: true },
  });
  const adv = await db.journalLine.aggregate({
    where: { accountCode: "ADVANCE" },
    _sum: { credit: true },
  });
  await posted("CASH", "2000");
  const after = await db.journalLine.aggregate({
    where: { accountCode: "CASH", custodianId: driver },
    _sum: { debit: true, credit: true },
  });
  expect(
    before._sum
      .debit!.minus(before._sum.credit ?? 0)
      .minus(after._sum.debit!.minus(after._sum.credit ?? 0))
      .toFixed(2),
  ).toBe("2000.00");
  expect(
    (
      await db.journalLine.aggregate({
        where: { accountCode: "ADVANCE" },
        _sum: { credit: true },
      })
    )._sum.credit?.toString(),
  ).toBe(adv._sum.credit?.toString());
});
it("EXP-03 personal expense, partial reimbursement, duplicate and reversal controls", async () => {
  const e = await posted();
  await fund();
  const cmd = {
    type: "reimburseExpense" as const,
    expenseId: e.id,
    amount: "250",
    custodianId: accountant,
    reference: randomUUID(),
    denominations: [{ value: "50", count: 5 }],
    date: businessDate(),
    reason: "Confirmed employee payout",
    evidence,
  };
  const key = randomUUID();
  const a = await fin(cmd, accountant, key),
    b = await fin(cmd, accountant, key);
  expect(a.id).toBe(b.id);
  await expect(
    fin({ ...cmd, reference: randomUUID() }, accountant),
  ).rejects.toThrow();
  const post = await db.expenseEvent.findFirstOrThrow({
    where: { expenseId: e.id, action: "POSTED" },
  });
  await expect(
    fin({
      type: "reverseJournal",
      id: post.journalId!,
      date: businessDate(),
      reason: "Must reverse reimbursement first",
      evidence,
    }),
  ).rejects.toThrow();
  await fin({
    type: "reverseJournal",
    id: a.journalId as string,
    date: businessDate(),
    reason: "Payout physically returned",
    evidence,
  });
  await fin({
    type: "reverseJournal",
    id: post.journalId!,
    date: businessDate(),
    reason: "Expense correction",
    evidence,
  });
  expect(
    (
      await db.$queryRaw<
        { status: string }[]
      >`SELECT status FROM "ExpenseState" WHERE id=${e.id}`
    )[0].status,
  ).toBe("REVERSED");
});
it("EXP-04 rejection, duplicate reference and immutable evidence", async () => {
  const e = await draft();
  const original = await db.expense.findUniqueOrThrow({ where: { id: e.id } });
  await expect(
    db.expense.create({
      data: { reference: original.reference, creatorId: driver },
    }),
  ).rejects.toThrow();
  await fin(
    {
      type: "expenseAttachment",
      expenseId: e.id,
      filename: "receipt.pdf",
      mime: "application/pdf",
      data: Buffer.from("%PDF-1.4 synthetic fixture").toString("base64"),
    },
    driver,
  );
  await expect(
    fin(
      {
        type: "expenseAttachment",
        expenseId: e.id,
        filename: "bad.html",
        mime: "image/png",
        data: Buffer.from("<script>bad</script>").toString("base64"),
      },
      driver,
    ),
  ).rejects.toThrow();
  await action(e.id, 0, "SUBMITTED", driver);
  await action(e.id, 1, "REJECTED");
  await expect(action(e.id, 2, "POSTED")).rejects.toThrow();
  await expect(
    db.expenseAttachment.updateMany({
      where: { expenseId: e.id },
      data: { filename: "changed.pdf" },
    }),
  ).rejects.toThrow();
});
it("EXP-05 configurable independent approval threshold and concurrent post", async () => {
  const c = await fin({
    type: "expenseCategory",
    code: randomUUID(),
    name: "Test toll policy",
    ownerAbove: "500",
    active: true,
    evidence,
  });
  const e = await fin(
    {
      type: "draftExpense",
      reference: randomUUID(),
      categoryId: c.id,
      date: businessDate(),
      incurredAt: new Date().toISOString(),
      description: "Toll",
      amount: "300",
      source: "PERSONAL",
      paidById: driver,
      evidence,
    },
    driver,
  );
  await action(e.id, 0, "SUBMITTED", driver);
  await action(e.id, 1, "APPROVED", accountant);
  const results = await Promise.allSettled([
    action(e.id, 2, "POSTED", accountant),
    action(e.id, 2, "POSTED", accountant),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
});

it("EXP-06 supplier payout reconciles AP, retries safely and rejects payments before payable exists", async () => {
  const f = await sample();
  await f.recognise();
  await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: "2026-01-01",
      evidence,
      legs: [
        {
          method: "CASH",
          amount: "500",
          denominations: [{ value: "500", count: 1 }],
        },
      ],
    },
    accountant,
  );
  const supplier = await db.stockLot.findFirstOrThrow({
    where: { productId: f.product.id },
  });
  const recognition = await db.inventoryRecognition.findFirstOrThrow({
    where: { lotId: supplier.id },
  });
  const cmd = {
    type: "paySupplier" as const,
    supplierId: recognition.supplierId!,
    amount: "500",
    custodianId: accountant,
    reference: randomUUID(),
    denominations: [{ value: "500", count: 1 }],
    date: businessDate(),
    reason: "Actual supplier cash payout",
    evidence,
  };
  await expect(
    fin({ ...cmd, date: "2026-01-02" }, accountant),
  ).rejects.toThrow();
  const key = randomUUID(),
    a = await fin(cmd, accountant, key),
    b = await fin(cmd, accountant, key);
  expect(a.id).toBe(b.id);
  const payable = await db.journalLine.aggregate({
    where: { accountCode: "AP", supplierId: recognition.supplierId },
    _sum: { debit: true, credit: true },
  });
  expect(payable._sum.credit!.minus(payable._sum.debit ?? 0).toFixed(2)).toBe(
    "2000.00",
  );
  await expect(
    fin(
      {
        ...cmd,
        reference: randomUUID(),
        amount: "2500",
        denominations: [{ value: "500", count: 5 }],
      },
      accountant,
    ),
  ).rejects.toThrow();
  await fin({
    type: "reverseJournal",
    id: a.journalId,
    date: businessDate(),
    reason: "Actual supplier refund returned",
    evidence,
  });
});

it("EXP-07 new expenses cannot bypass current policy using obsolete category ID", async () => {
  const code = randomUUID(),
    old = await fin({
      type: "expenseCategory",
      code,
      name: "Superseded test policy",
      ownerAbove: "9999",
      active: true,
      evidence,
    });
  await fin({
    type: "expenseCategory",
    code,
    name: "Owner approval now required",
    ownerAbove: "0",
    active: true,
    evidence,
  });
  await expect(
    fin(
      {
        type: "draftExpense",
        reference: randomUUID(),
        categoryId: old.id,
        date: businessDate(),
        incurredAt: new Date().toISOString(),
        description: "Stale policy attempt",
        amount: "100",
        source: "PERSONAL",
        paidById: driver,
        evidence,
      },
      driver,
    ),
  ).rejects.toThrow();
});

it("EXP-08 bank expense and bank reimbursement use bank once and preserve customer funds", async () => {
  const f = await sample();
  const bank = await fin({
    type: "configureBank",
    label: "Expense test bank",
    reference: randomUUID(),
    evidence,
  });
  const receipt = (await fin(
    {
      type: "recordPayment",
      customerId: f.customer.id,
      reference: randomUUID(),
      date: businessDate(),
      evidence,
      legs: [
        {
          method: "BANK",
          amount: "1000",
          bankAccountId: bank.id,
          externalReference: randomUUID(),
          denominations: [],
        },
      ],
    },
    accountant,
  )) as unknown as { payments: { id: string }[] };
  await fin(
    {
      type: "verifyPayment",
      id: receipt.payments[0].id,
      status: "VERIFIED",
      date: businessDate(),
      reason: "Synthetic independent bank evidence",
      evidence,
    },
    owner,
  );
  const e = await fin(
    {
      type: "draftExpense",
      reference: randomUUID(),
      categoryId: "expense-category-4",
      date: businessDate(),
      incurredAt: new Date().toISOString(),
      description: "Bank-paid operating expense",
      amount: "300",
      source: "BANK",
      paidById: accountant,
      bankAccountId: bank.id,
      evidence,
    },
    accountant,
  );
  await action(e.id, 0, "SUBMITTED", accountant);
  await action(e.id, 1, "APPROVED", owner);
  const posted = await action(e.id, 2, "POSTED", accountant);
  const expenseLines = await db.journalLine.findMany({
    where: { entryId: posted.journalId },
  });
  expect(
    expenseLines.find((l) => l.accountCode === "BANK")?.credit.toFixed(2),
  ).toBe("300.00");
  expect(
    expenseLines.find((l) => l.accountCode === "OPEX")?.debit.toFixed(2),
  ).toBe("300.00");
  const personal = await draft("PERSONAL", "200");
  await action(personal.id, 0, "SUBMITTED", driver);
  await action(personal.id, 1, "APPROVED", owner);
  await action(personal.id, 2, "POSTED", accountant);
  const command = {
    type: "reimburseExpense" as const,
    expenseId: personal.id,
    amount: "200",
    bankAccountId: bank.id,
    reference: randomUUID(),
    denominations: [],
    date: businessDate(),
    reason: "Synthetic bank reimbursement",
    evidence,
  };
  const key = randomUUID();
  const payout = await fin(command, accountant, key);
  expect((await fin(command, accountant, key)).id).toBe(payout.id);
  const [balance] = await db.$queryRaw<
    { amount: string }[]
  >`SELECT sum(debit-credit)::text amount FROM "JournalLine" WHERE "accountCode"='BANK' AND "bankAccountId"=${bank.id}`;
  expect(Number(balance.amount)).toBe(500);
  const [advance] = await db.$queryRaw<
    { amount: string }[]
  >`SELECT sum(credit-debit)::text amount FROM "JournalLine" WHERE "accountCode"='ADVANCE' AND "customerId"=${f.customer.id}`;
  expect(Number(advance.amount)).toBe(1000);
  expect(
    await db.journalLine.count({
      where: { entryId: payout.journalId, accountCode: "CASH" },
    }),
  ).toBe(0);
});
