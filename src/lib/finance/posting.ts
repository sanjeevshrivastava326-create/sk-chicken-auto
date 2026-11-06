import { Prisma } from "@/generated/prisma/client";
type Tx = Prisma.TransactionClient;
export async function journal(
  tx: Tx,
  actorId: string,
  key: string,
  kind: string,
  sourceId: string,
  date: string,
  reason: string,
  evidence: string,
  reversalOf?: string,
) {
  return tx.journalEntry.create({
    data: {
      kind,
      sourceId,
      date,
      reason,
      evidence,
      actorId,
      requestId: key,
      reversalOf,
    },
  });
}
export async function lines(tx: Tx, id: string) {
  const expected = await tx.$queryRaw<
    {
      code: string;
      customer: string | null;
      supplier: string | null;
      custodian: string | null;
      bank: string | null;
      employee: string | null;
      amount: Prisma.Decimal;
    }[]
  >`SELECT * FROM finance_expected_postings(${id})`;
  for (const l of expected) {
    if (l.amount.isZero()) continue;
    await tx.journalLine.create({
      data: {
        entryId: id,
        accountCode: l.code,
        customerId: l.customer,
        supplierId: l.supplier,
        custodianId: l.custodian,
        bankAccountId: l.bank,
        employeeId: l.employee,
        debit: Prisma.Decimal.max(l.amount, 0),
        credit: Prisma.Decimal.max(l.amount.negated(), 0),
      },
    });
  }
}
