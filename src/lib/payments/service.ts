import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { check } from "../trading/validation";
import { D, businessDate } from "../trading/math";
import { journal, lines } from "../finance/posting";
import type { PaymentCommand } from "./validation";
import { enqueueNotification } from "../integrations/whatsapp/service";
type Tx = Prisma.TransactionClient;
export async function executePaymentCommand(
  tx: Tx,
  actor: { id: string; role: string },
  c: PaymentCommand,
  key: string,
) {
  const json = (v: unknown) =>
    JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
  const authorised = ["OWNER", "ACCOUNTANT"].includes(actor.role);
  switch (c.type) {
    case "submitCashTransfer": {
      check(
        c.kind === "HANDOVER" || authorised,
        "Only accountant/Owner may submit deposits",
        403,
      );
      const [balance] = await tx.$queryRaw<
        { amount: Prisma.Decimal }[]
      >`SELECT cash_available(${actor.id}) amount`;
      const expected = c.kind === "HANDOVER" ? balance.amount : D(c.declared);
      check(expected.gt(0), "No cash available to transfer", 422);
      const id = randomUUID(),
        j =
          c.kind === "DEPOSIT"
            ? await journal(
                tx,
                actor.id,
                key,
                "DEPOSIT_SUBMIT",
                id,
                c.date,
                c.reason,
                c.evidence,
              )
            : null;
      const t = await tx.cashTransfer.create({
        data: {
          id,
          kind: c.kind,
          fromId: actor.id,
          toId: c.toId,
          bankAccountId: c.bankAccountId,
          expected,
          declared: c.declared,
          denominations: json(c.denominations),
          date: c.date,
          reference: c.reference,
          reason: c.reason,
          evidence: c.evidence,
          journalId: j?.id,
        },
      });
      if (j) await lines(tx, j.id);
      return t;
    }
    case "reviewCashTransfer": {
      const [t] = await tx.$queryRaw<
        {
          id: string;
          kind: string;
          fromId: string;
          toId: string;
          expected: Prisma.Decimal;
          declared: Prisma.Decimal;
          status: string;
          sequence: number;
          counted: Prisma.Decimal | null;
        }[]
      >`SELECT * FROM "CashTransferState" WHERE id=${c.id}`;
      check(t, "Transfer not found", 404);
      check(t.sequence === c.expectedSequence, "Stale review; refresh", 409);
      if (c.decision === "CANCEL")
        check(
          t.fromId === actor.id &&
            t.kind === "HANDOVER" &&
            t.status === "SUBMITTED",
          "Only own uncounted handover may be cancelled",
          403,
        );
      else {
        check(
          authorised && t.fromId !== actor.id,
          "Independent authorised review required",
          403,
        );
        if (c.decision === "APPROVE")
          check(actor.role === "OWNER", "Owner approval required", 403);
        if (c.decision === "COUNT" && t.kind === "HANDOVER")
          check(
            t.toId === actor.id,
            "Only designated recipient may count",
            403,
          );
      }
      const counted =
        c.decision === "APPROVE"
          ? t.counted
          : c.counted === undefined
            ? null
            : D(c.counted);
      check(
        c.decision !== "COUNT" || counted !== null,
        "Counted amount required",
        422,
      );
      const status =
        c.decision === "CANCEL"
          ? "CANCELLED"
          : c.decision === "REJECT"
            ? "REJECTED"
            : c.decision === "APPROVE" ||
                (counted?.eq(t.expected) && t.declared.eq(t.expected))
              ? "VERIFIED"
              : "DISCREPANCY";
      const id = randomUUID(),
        j =
          status === "VERIFIED"
            ? await journal(
                tx,
                actor.id,
                key,
                t.kind === "HANDOVER" ? "HANDOVER" : "DEPOSIT_VERIFY",
                id,
                c.date,
                c.reason,
                c.evidence,
              )
            : null;
      const r = await tx.cashReview.create({
        data: {
          id,
          transferId: t.id,
          sequence: c.expectedSequence + 1,
          decision: c.decision,
          status,
          counted,
          denominations: json(c.denominations),
          actorId: actor.id,
          reason: c.reason,
          evidence: c.evidence,
          journalId: j?.id,
        },
      });
      if (j) await lines(tx, j.id);
      return r;
    }
    case "configureBank":
      return tx.bankAccount.create({
        data: {
          label: c.label,
          reference: c.reference,
          evidence: c.evidence,
          actorId: actor.id,
        },
      });
    case "configureDenomination":
      check(D(c.value).gt(0), "Positive denomination required", 422);
      return tx.cashDenomination.create({
        data: { value: c.value, evidence: c.evidence, actorId: actor.id },
      });
    case "recordPayment": {
      check(
        authorised || c.date === businessDate(),
        "Collectors must record today's collection date",
        422,
      );
      const customer = await tx.customer.findUnique({
        where: { id: c.customerId },
      });
      check(customer?.active, "Active customer required", 422);
      const [permission] = await tx.$queryRaw<
        { allowed: boolean }[]
      >`SELECT can_collect(${actor.id},${c.customerId}) allowed`;
      check(permission.allowed, "Customer not assigned", 403);
      const collectionId = randomUUID(),
        payments = [];
      for (const [index, l] of c.legs.entries()) {
        check(D(l.amount).gt(0), "Payment amount must be positive", 422);
        check(
          l.method === "CASH"
            ? !l.bankAccountId && !l.externalReference
            : !!l.bankAccountId && !!l.externalReference,
          "Cash and digital references must match payment method",
          422,
        );
        const p = await tx.payment.create({
          data: {
            ...l,
            amount: l.amount,
            denominations: json(l.denominations),
            externalReference: l.externalReference?.toUpperCase(),
            id: randomUUID(),
            collectionId,
            reference: c.reference + "/" + (index + 1),
            customerId: c.customerId,
            collectorId: actor.id,
            date: c.date,
            evidence: c.evidence,
          },
        });
        if (l.method === "CASH") {
          const id = randomUUID();
          const j = await journal(
            tx,
            actor.id,
            key + "/cash/" + index,
            "PAYMENT",
            id,
            c.date,
            "Counted customer cash",
            c.evidence,
          );
          await tx.paymentDecision.create({
            data: {
              id,
              paymentId: p.id,
              status: "VERIFIED",
              actorId: actor.id,
              reason: "Denominations matched declared collection",
              evidence: c.evidence,
              journalId: j.id,
            },
          });
          await lines(tx, j.id);
          await enqueueNotification(
            tx,
            "PAYMENT_CONFIRMATION",
            c.customerId,
            "Payment",
            p.id,
            "PAYMENT_CONFIRMATION:" + p.id,
          );
        }
        payments.push(p);
      }
      return { id: collectionId, payments };
    }
    case "verifyPayment": {
      const p = await tx.payment.findUnique({ where: { id: c.id } });
      check(p, "Payment not found", 404);
      check(
        p.method !== "CASH",
        "Cash was already confirmed by its collector",
        422,
      );
      check(p.collectorId !== actor.id, "Independent verifier required", 403);
      check(
        c.status !== "VERIFIED" || p.method !== "GATEWAY",
        "Gateway payments are verified only by signed provider events",
        422,
      );
      check(c.date >= p.date, "Verification cannot predate payment", 422);
      const id = randomUUID(),
        j =
          c.status === "VERIFIED"
            ? await journal(
                tx,
                actor.id,
                key,
                "PAYMENT",
                id,
                c.date,
                c.reason,
                c.evidence,
              )
            : null;
      const d = await tx.paymentDecision.create({
        data: {
          id,
          paymentId: p.id,
          status: c.status,
          actorId: actor.id,
          reason: c.reason,
          evidence: c.evidence,
          journalId: j?.id,
        },
      });
      if (j) {
        await lines(tx, j.id);
        await enqueueNotification(
          tx,
          "PAYMENT_CONFIRMATION",
          p.customerId,
          "Payment",
          p.id,
          "PAYMENT_CONFIRMATION:" + p.id,
        );
      }
      return d;
    }
    case "allocatePayment": {
      const p = await tx.payment.findUnique({ where: { id: c.paymentId } });
      check(p, "Payment not found", 404);
      check(
        authorised || p.collectorId === actor.id,
        "Only own collections may be allocated",
        403,
      );
      const allocations = [];
      for (const [index, a] of c.allocations.entries()) {
        check(D(a.amount).gt(0), "Positive allocation required", 422);
        const id = randomUUID();
        const j = await journal(
          tx,
          actor.id,
          key + "/" + index,
          "ALLOCATION",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
        const row = await tx.paymentAllocation.create({
          data: {
            id,
            paymentId: p.id,
            invoiceId: a.invoiceId,
            amount: a.amount,
            journalId: j.id,
          },
        });
        await lines(tx, j.id);
        allocations.push(row);
      }
      return { id: p.id, allocations };
    }
    case "refundPayment": {
      check(
        Boolean(c.custodianId) !== Boolean(c.bankAccountId),
        "Choose cash custodian or bank account",
        422,
      );
      check(D(c.amount).gt(0), "Positive refund required", 422);
      const id = randomUUID(),
        j = await journal(
          tx,
          actor.id,
          key,
          "REFUND",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
      const r = await tx.paymentRefund.create({
        data: {
          id,
          paymentId: c.paymentId,
          amount: c.amount,
          custodianId: c.custodianId,
          bankAccountId: c.bankAccountId,
          reference: c.reference,
          denominations: json(c.denominations),
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      return r;
    }
  }
}
