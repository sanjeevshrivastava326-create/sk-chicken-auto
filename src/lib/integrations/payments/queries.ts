import { db } from "@/lib/db";
import { check } from "../../trading/validation";
import { businessDate } from "../../trading/math";
import { gatewayStatus } from "./config";
import { settlementProposals } from "./service";

type Row = Record<string, unknown>;
const plain = <T>(rows: T) => JSON.parse(JSON.stringify(rows)) as T;

export async function readGateway(
  userId: string,
  resource: string,
  q: { q?: string; id?: string; date?: string; status?: string },
) {
  const user = await db.user.findUnique({ where: { id: userId } });
  check(
    user?.active && ["OWNER", "ACCOUNTANT"].includes(user.role),
    "Forbidden",
    403,
  );
  const term = "%" + (q.q ?? "").trim().slice(0, 80) + "%";
  switch (resource) {
    case "status": {
      const [counts] = await db.$queryRaw<Row[]>`SELECT
        (SELECT count(*) FROM "GatewayEventState" WHERE status='FAILED')::int AS "failedEvents",
        (SELECT count(*) FROM "GatewayEventState" WHERE status='DEAD')::int AS "deadEvents",
        (SELECT count(*) FROM "GatewayEventState" WHERE status='RECEIVED')::int AS "pendingEvents",
        (SELECT count(*) FROM "PaymentLinkState" WHERE status IN ('CREATED','PARTIALLY_PAID') AND "expiresAt">now())::int AS "openLinks",
        (SELECT count(*) FROM "GatewayPaymentState" WHERE NOT settled AND "ledgerStatus"='VERIFIED')::int AS "unsettledPayments",
        (SELECT count(*) FROM "GatewayRefundState" WHERE status='FAILED' AND NOT reversed)::int AS "failedRefunds",
        (SELECT max("receivedAt") FROM "GatewayEvent") AS "lastEventAt"`;
      return plain({ gateway: gatewayStatus(), ...counts });
    }
    case "options": {
      const [customers, invoices, banks] = await Promise.all([
        // Only customers with outstanding posted invoices can receive a link.
        db.$queryRaw<
          Row[]
        >`SELECT c.id,c.name,c.code FROM "Customer" c JOIN "InvoiceBalances" b ON b."customerId"=c.id WHERE c.active AND b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 GROUP BY c.id ORDER BY max(b.date) DESC,c.name LIMIT 500`,
        db.$queryRaw<
          Row[]
        >`SELECT b.id,b.number,b."customerId",c.name AS customer,(b.total-b.credited-b.paid)::text AS open FROM "InvoiceBalances" b JOIN "Customer" c ON c.id=b."customerId" WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 ORDER BY b.date DESC LIMIT 500`,
        db.bankAccount.findMany({
          select: { id: true, label: true },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return plain({ customers, invoices, banks });
    }
    case "links":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT l.id,l.provider,l.mode,l."providerLinkId",l."referenceId",l.amount::text,l.paid::text,l.status,l."shortUrl",l."expiresAt",l."createdAt",l.description,c.name AS customer,i.number AS invoice,
          (SELECT json_agg(json_build_object('status',e.status,'source',e.source,'detail',e.detail,'at',e."createdAt") ORDER BY e."createdAt") FROM "PaymentLinkEvent" e WHERE e."linkId"=l.id) AS history
          FROM "PaymentLinkState" l JOIN "Customer" c ON c.id=l."customerId" LEFT JOIN "Invoice" i ON i.id=l."invoiceId"
          WHERE c.name ILIKE ${term} OR l."referenceId" ILIKE ${term} OR COALESCE(i.number,'') ILIKE ${term} ORDER BY l."createdAt" DESC LIMIT 100`,
      );
    case "transactions":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT g.id,g.provider,g."providerPaymentId",g.amount::text,g.fee::text,g.tax::text,g.method,g."capturedAt",g."ledgerStatus",g.allocated::text,g.refunded::text,g.settled,g."settlementId",g.reference,c.name AS customer,l."referenceId" AS "linkReference"
          FROM "GatewayPaymentState" g JOIN "Customer" c ON c.id=g."customerId" JOIN "PaymentLink" l ON l.id=g."linkId"
          WHERE c.name ILIKE ${term} OR g."providerPaymentId" ILIKE ${term} ORDER BY g."capturedAt" DESC LIMIT 100`,
      );
    case "refunds":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT r.id,r.provider,r."providerRefundId",r.amount::text,r.status,r.reversed,r."createdAt",g."providerPaymentId",c.name AS customer,p."journalId"
          FROM "GatewayRefundState" r JOIN "GatewayPayment" g ON g.id=r."gatewayPaymentId" JOIN "Payment" pay ON pay.id=g."paymentId" JOIN "Customer" c ON c.id=pay."customerId" JOIN "PaymentRefund" p ON p.id=r."paymentRefundId"
          ORDER BY r."createdAt" DESC LIMIT 100`,
      );
    case "events":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT id,provider,"eventId","eventType",status,attempts,detail,"nextAttemptAt","receivedAt","lastAttemptAt" FROM "GatewayEventState"
          WHERE (${q.status ?? ""}='' OR status=${q.status ?? ""}) AND ("eventType" ILIKE ${term} OR "eventId" ILIKE ${term}) ORDER BY "receivedAt" DESC LIMIT 100`,
      );
    case "event": {
      check(q.id, "Event id required", 422);
      const e = await db.gatewayEvent.findUnique({ where: { id: q.id } });
      check(e, "Event not found", 404);
      const attempts = await db.gatewayEventAttempt.findMany({
        where: { eventId: e.id },
        orderBy: { attempt: "asc" },
      });
      return plain({ ...e, attempts });
    }
    case "reconciliation": {
      const [r] = await db.$queryRaw<Row[]>`SELECT
        (SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "accountCode"='GATEWAY_CLEARING')::text AS "clearingBalance",
        (SELECT COALESCE(sum(amount),0) FROM "GatewayPaymentState" WHERE NOT settled AND "ledgerStatus"='VERIFIED')::text AS "unsettledCaptures",
        (SELECT COALESCE(sum(r.amount),0) FROM "GatewayRefundState" r WHERE NOT r.reversed AND NOT EXISTS(SELECT 1 FROM "GatewaySettlementItem" i WHERE i."gatewayRefundId"=r.id))::text AS "unsettledRefunds",
        (SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "accountCode"='GATEWAY_FEES')::text AS "feesPosted"`;
      const settlements = await db.$queryRaw<
        Row[]
      >`SELECT s.id,s.provider,s."providerSettlementId",s.utr,s.date,s.payments::text,s.refunds::text,s.fees::text,s.tax::text,s.net::text,s."journalId",b.label AS bank,s."createdAt" FROM "GatewaySettlement" s JOIN "BankAccount" b ON b.id=s."bankAccountId" ORDER BY s.date DESC,s."createdAt" DESC LIMIT 100`;
      const expected = Number(r.unsettledCaptures) - Number(r.unsettledRefunds);
      return plain({
        ...r,
        expectedClearing: expected.toFixed(2),
        difference: (Number(r.clearingBalance) - expected).toFixed(2),
        settlements,
      });
    }
    case "settlement-preview": {
      const date =
        q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date) ? q.date : businessDate();
      return plain({ date, proposals: await settlementProposals(date) });
    }
  }
  check(false, "Unknown resource", 404);
}
