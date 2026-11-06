import { Prisma } from "@/generated/prisma/client";
import { randomUUID } from "node:crypto";
import { check } from "../trading/validation";
import { journal, lines } from "../finance/posting";
import type { ClosingCommand } from "./validation";
export async function executeClosingCommand(
  tx: Prisma.TransactionClient,
  a: { id: string; role: string },
  c: ClosingCommand,
  key: string,
) {
  switch (c.type) {
    case "openClosing":
      return tx.closingSession.create({
        data: { date: c.date, actorId: a.id },
      });
    case "countClosingCash": {
      check(a.id !== c.custodianId, "Independent cash count required", 403);
      const [b] = await tx.$queryRaw<
        { amount: Prisma.Decimal }[]
      >`SELECT COALESCE(sum(l.debit-l.credit),0) amount FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."accountCode"='CASH' AND l."custodianId"=${c.custodianId} AND j.date<=${c.date}`;
      const last = await tx.closingCount.findFirst({
        where: { date: c.date, custodianId: c.custodianId },
        orderBy: { sequence: "desc" },
      });
      return tx.closingCount.create({
        data: {
          date: c.date,
          custodianId: c.custodianId,
          sequence: (last?.sequence ?? 0) + 1,
          expected: b.amount,
          counted: c.counted,
          denominations: c.denominations as Prisma.InputJsonValue,
          actorId: a.id,
          evidence: c.evidence,
        },
      });
    }
    case "closingAction": {
      check(
        c.action !== "CLOSED" || c.acknowledgeWarnings,
        "Acknowledge closing warnings",
        422,
      );
      if (c.action === "REOPENED")
        check(a.role === "OWNER", "Owner reopening required", 403);
      return tx.closingEvent.create({
        data: {
          date: c.date,
          sequence: c.expectedSequence + 1,
          action: c.action,
          acknowledgeWarnings: c.acknowledgeWarnings,
          actorId: a.id,
          reason: c.reason,
          evidence: c.evidence,
          snapshot: {},
        },
      });
    }
    case "resolveClosingCash": {
      const count = await tx.closingCount.findUnique({
        where: { id: c.countId },
      });
      check(count, "Count not found", 404);
      const id = randomUUID(),
        j = await journal(
          tx,
          a.id,
          key,
          "CASH_ADJUST",
          id,
          count.date,
          c.reason,
          c.evidence,
        );
      const r = await tx.closingAdjustment.create({
        data: {
          id,
          countId: count.id,
          amount: count.counted.minus(count.expected),
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      return r;
    }
  }
}
