import { randomUUID, createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { check } from "../trading/validation";
import { D, businessDate } from "../trading/math";
import { journal, lines } from "../finance/posting";
import type { ExpenseCommand } from "./validation";
export type ExpenseState = {
  id: string;
  creatorId: string;
  reference: string;
  revisionId: string;
  version: number;
  sequence: number;
  status: string;
  date: string;
  amount: Prisma.Decimal;
  paidById: string;
  source: string;
  categoryId: string;
};
export async function executeExpenseCommand(
  tx: Prisma.TransactionClient,
  actor: { id: string; role: string },
  c: ExpenseCommand,
  key: string,
) {
  const admin = ["OWNER", "ACCOUNTANT"].includes(actor.role);
  switch (c.type) {
    case "expenseCategory": {
      const last = await tx.expenseCategory.findFirst({
        where: { code: c.code },
        orderBy: { version: "desc" },
      });
      return tx.expenseCategory.create({
        data: {
          code: c.code,
          name: c.name,
          version: (last?.version ?? 0) + 1,
          ownerAbove: c.ownerAbove,
          active: c.active,
          evidence: c.evidence,
          actorId: actor.id,
        },
      });
    }
    case "draftExpense": {
      check(D(c.amount).gt(0), "Positive expense required", 422);
      check(
        businessDate(new Date(c.incurredAt)) === c.date,
        "Expense time and business date disagree",
        422,
      );
      check(
        c.source === "BANK" ? !!c.bankAccountId : !c.bankAccountId,
        "Payment source and bank must agree",
        422,
      );
      check(
        admin || c.paidById === actor.id,
        "Only own expenses may be entered",
        403,
      );
      check(
        admin || c.source !== "BANK",
        "Company bank expense requires accountant",
        403,
      );
      const payer = await tx.user.findUnique({ where: { id: c.paidById } });
      check(payer?.active, "Active paid-by employee required", 422);
      const old = c.id
        ? await tx.expense.findUnique({ where: { id: c.id } })
        : null;
      if (c.id)
        check(
          old &&
            (old.creatorId === actor.id || admin) &&
            old.reference === c.reference,
          "Expense edit forbidden or reference changed",
          403,
        );
      const last = c.id
        ? await tx.expenseRevision.findFirst({
            where: { expenseId: c.id },
            orderBy: { version: "desc" },
          })
        : null;
      if (c.id)
        check(
          last?.version === c.expectedVersion,
          "Stale expense draft; refresh",
          409,
        );
      const e =
        old ??
        (await tx.expense.create({
          data: { reference: c.reference, creatorId: actor.id },
        }));
      const r = await tx.expenseRevision.create({
        data: {
          expenseId: e.id,
          version: (last?.version ?? 0) + 1,
          categoryId: c.categoryId,
          date: c.date,
          incurredAt: new Date(c.incurredAt),
          description: c.description,
          amount: c.amount,
          source: c.source,
          paidById: c.paidById,
          bankAccountId: c.bankAccountId,
          tripId: c.tripId,
          vehicle: c.vehicle,
          supplierId: c.supplierId,
          evidence: c.evidence,
          actorId: actor.id,
        },
      });
      return { id: e.id, revision: r };
    }
    case "expenseAttachment": {
      const e = await tx.expense.findUnique({ where: { id: c.expenseId } });
      check(
        e && (admin || e.creatorId === actor.id),
        "Evidence access forbidden",
        403,
      );
      const data = Buffer.from(c.data, "base64");
      check(
        data.length <= 512000 && data.toString("base64") === c.data,
        "Invalid or oversized attachment",
        422,
      );
      const valid =
        c.mime === "application/pdf"
          ? data.subarray(0, 5).toString() === "%PDF-"
          : c.mime === "image/png"
            ? data
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            : data[0] === 255 && data[1] === 216 && data[2] === 255;
      check(valid, "Attachment content does not match allowed type", 422);
      const a = await tx.expenseAttachment.create({
        data: {
          expenseId: c.expenseId,
          filename: c.filename,
          mime: c.mime,
          data: c.data,
          actorId: actor.id,
          sha256: createHash("sha256").update(data).digest("hex"),
        } as unknown as Prisma.ExpenseAttachmentUncheckedCreateInput,
      });
      return { id: a.id, filename: a.filename, sha256: a.sha256 };
    }
    case "expenseAction": {
      const [e] = await tx.$queryRaw<
        ExpenseState[]
      >`SELECT * FROM "ExpenseState" WHERE id=${c.id}`;
      check(e, "Expense not found", 404);
      check(e.sequence === c.expectedSequence, "Stale expense; refresh", 409);
      if (c.action === "SUBMITTED")
        check(
          admin || e.creatorId === actor.id,
          "Only own submission allowed",
          403,
        );
      else {
        check(admin, "Expense approval/posting forbidden", 403);
        if (c.action !== "POSTED")
          check(
            actor.id !== e.creatorId && actor.id !== e.paidById,
            "Independent expense approval required",
            403,
          );
      }
      const id = randomUUID(),
        j =
          c.action === "POSTED"
            ? await journal(
                tx,
                actor.id,
                key,
                "EXPENSE",
                id,
                e.date,
                c.reason,
                c.evidence,
              )
            : null;
      const event = await tx.expenseEvent.create({
        data: {
          id,
          expenseId: e.id,
          sequence: e.sequence + 1,
          revisionId: e.revisionId,
          action: c.action,
          actorId: actor.id,
          reason: c.reason,
          evidence: c.evidence,
          journalId: j?.id,
        },
      });
      if (j) await lines(tx, j.id);
      return event;
    }
    case "reimburseExpense":
    case "paySupplier": {
      check(
        Boolean(c.custodianId) !== Boolean(c.bankAccountId),
        "Choose cash payer or bank",
        422,
      );
      check(D(c.amount).gt(0), "Positive payout required", 422);
      const id = randomUUID(),
        j = await journal(
          tx,
          actor.id,
          key,
          c.type === "reimburseExpense" ? "REIMBURSEMENT" : "SUPPLIER_PAY",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
      const common = {
        id,
        amount: c.amount,
        custodianId: c.custodianId,
        bankAccountId: c.bankAccountId,
        reference: c.reference,
        denominations: c.denominations as Prisma.InputJsonValue,
        journalId: j.id,
      };
      const p =
        c.type === "reimburseExpense"
          ? await tx.employeeReimbursement.create({
              data: { ...common, expenseId: c.expenseId },
            })
          : await tx.supplierSettlement.create({
              data: { ...common, supplierId: c.supplierId },
            });
      await lines(tx, j.id);
      return p;
    }
  }
}
