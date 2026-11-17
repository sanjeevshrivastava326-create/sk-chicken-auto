import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { check } from "../trading/validation";
export async function readPayments(
  actorId: string,
  resource: string,
  o: {
    id?: string;
    ids?: string[];
    q?: string;
    view?: string;
    page?: number;
  } = {},
) {
  return db.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      const admin = ["OWNER", "ACCOUNTANT"].includes(actor.role),
        page = o.page ?? 1;
      check(
        Number.isInteger(page) && page > 0 && page <= 10000,
        "Invalid page",
        422,
      );
      const skip = (page - 1) * 50;
      if (resource === "catalog")
        return {
          customers:
            await tx.$queryRaw`SELECT id,name,code FROM "Customer" WHERE active AND can_collect(${actorId},id) ORDER BY name`,
          denominations: await tx.cashDenomination.findMany({
            select: { value: true },
            orderBy: { value: "desc" },
          }),
          banks: await tx.bankAccount.findMany({
            select: { id: true, label: true },
          }),
          recipients: await tx.user.findMany({
            where: {
              active: true,
              role: { in: ["OWNER", "ACCOUNTANT"] },
              id: { not: "system-payment-gateway" },
            },
            select: { id: true, name: true },
          }),
          ...(admin
            ? {
                custodians: await tx.user.findMany({
                  where: {
                    active: true,
                    id: { not: "system-payment-gateway" },
                  },
                  select: { id: true, name: true },
                }),
              }
            : {}),
        };
      if (resource === "customer-invoices") {
        check(o.id, "Choose customer", 422);
        const [p] = await tx.$queryRaw<
          { ok: boolean }[]
        >`SELECT can_collect(${actorId},${o.id}) ok`;
        check(admin || p.ok, "Customer not assigned", 403);
        return tx.$queryRaw`SELECT b.id,b.number,b.date,b.total,b.credited,b.paid,b.total-b.credited-b.paid outstanding FROM "InvoiceBalances" b WHERE b."customerId"=${o.id} AND b.status='POSTED' AND NOT b.reversed ORDER BY b.date DESC LIMIT 50 OFFSET ${skip}`;
      }
      if (resource === "open-invoices") {
        // Batch allocation targets for up to 50 customers in one request.
        const ids = [...new Set((o.ids ?? []).filter(Boolean))];
        check(ids.length > 0 && ids.length <= 50, "Choose 1-50 customers", 422);
        if (!admin) {
          const [p] = await tx.$queryRaw<
            { ok: boolean }[]
          >`SELECT bool_and(can_collect(${actorId},x)) ok FROM unnest(${ids}::text[]) x`;
          check(p.ok, "Customer not assigned", 403);
        }
        const list = await tx.$queryRaw<
          (Record<string, unknown> & { customerId: string })[]
        >`SELECT b."customerId",b.id,b.number,b.date,b.total,b.credited,b.paid,b.total-b.credited-b.paid outstanding FROM "InvoiceBalances" b WHERE b."customerId"=ANY(${ids}::text[]) AND b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 ORDER BY b.date DESC`;
        return Object.fromEntries(
          ids.map((id) => [id, list.filter((i) => i.customerId === id)]),
        );
      }
      if (resource === "payments") {
        const filter = Prisma.sql`${o.view === "advances" ? Prisma.sql`b.status='VERIFIED' AND b.amount-b.allocated-b.refunded>0` : o.view === "digital" ? Prisma.sql`b.method<>'CASH'` : Prisma.sql`true`} AND ${admin ? Prisma.sql`true` : Prisma.sql`b."collectorId"=${actorId}`} AND ${o.id ? Prisma.sql`b.id=${o.id}` : Prisma.sql`true`} AND (b.reference ILIKE ${"%" + (o.q ?? "") + "%"} OR c.name ILIKE ${"%" + (o.q ?? "") + "%"})`;
        const list = await tx.$queryRaw<
          (Record<string, unknown> & { id: string })[]
        >(
          Prisma.sql`SELECT b.*,c.name AS customer,u.name AS collector,CASE WHEN b.status='VERIFIED' THEN b.amount-b.allocated-b.refunded ELSE 0 END AS advance FROM "PaymentBalances" b JOIN "Customer" c ON c.id=b."customerId" JOIN "User" u ON u.id=b."collectorId" WHERE ${filter} ORDER BY b."createdAt" DESC LIMIT 50 OFFSET ${skip}`,
        );
        for (const p of list) {
          p.allocations =
            await tx.$queryRaw`SELECT a.*,i.number,EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=a."journalId") AS reversed FROM "PaymentAllocation" a JOIN "Invoice" i ON i.id=a."invoiceId" WHERE a."paymentId"=${p.id}`;
          p.refunds =
            await tx.$queryRaw`SELECT r.*,EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId") AS reversed FROM "PaymentRefund" r WHERE r."paymentId"=${p.id}`;
          p.decision = await tx.paymentDecision.findUnique({
            where: { paymentId: p.id },
          });
        }
        return list;
      }
      if (resource === "transfers")
        return tx.$queryRaw(
          Prisma.sql`SELECT t.*,u.name AS sender,v.name AS recipient,b.label AS bank,(SELECT COALESCE(jsonb_agg(r ORDER BY r.sequence),'[]'::jsonb) FROM "CashReview" r WHERE r."transferId"=t.id) AS reviews FROM "CashTransferState" t JOIN "User" u ON u.id=t."fromId" LEFT JOIN "User" v ON v.id=t."toId" LEFT JOIN "BankAccount" b ON b.id=t."bankAccountId" WHERE ${admin ? Prisma.sql`true` : Prisma.sql`t."fromId"=${actorId}`} AND ${o.id ? Prisma.sql`t.id=${o.id}` : Prisma.sql`true`} AND (t.reference ILIKE ${"%" + (o.q ?? "") + "%"} OR u.name ILIKE ${"%" + (o.q ?? "") + "%"}) AND ${o.view === "deposits" ? Prisma.sql`t.kind='DEPOSIT'` : o.view === "handover" ? Prisma.sql`t.kind='HANDOVER'` : o.view === "discrepancies" ? Prisma.sql`t.status='DISCREPANCY'` : Prisma.sql`true`} ORDER BY t."createdAt" DESC LIMIT 50 OFFSET ${skip}`,
        );
      if (resource === "custody")
        return tx.$queryRaw(
          Prisma.sql`SELECT u.id,u.name,u.role,COALESCE(sum(l.debit-l.credit),0) AS held,cash_available(u.id) available,COALESCE(sum(l.debit-l.credit),0)-cash_available(u.id) reserved FROM "User" u LEFT JOIN "JournalLine" l ON l."custodianId"=u.id WHERE ${admin ? Prisma.sql`true` : Prisma.sql`u.id=${actorId}`} GROUP BY u.id ORDER BY u.name`,
        );
      if (resource === "reconciliation") {
        check(admin, "Forbidden", 403);
        return {
          payments:
            await tx.$queryRaw`SELECT method,status,count(*)::int records,sum(amount) amount,sum(allocated) allocated,sum(refunded) refunded,sum(CASE WHEN status='VERIFIED' THEN amount-allocated-refunded ELSE 0 END) advance FROM "PaymentBalances" GROUP BY method,status ORDER BY method,status`,
          balances:
            await tx.$queryRaw`SELECT "accountCode",sum(debit-credit) amount FROM "JournalLine" WHERE "accountCode" IN ('CASH','BANK','ADVANCE','AR','CASH_DIFF','DEPOSIT_PENDING') GROUP BY "accountCode" ORDER BY "accountCode"`,
          exceptions:
            await tx.$queryRaw`SELECT t.id,t.kind,t.reference,t.status,t.expected,t.declared,t.counted FROM "CashTransferState" t WHERE t.status IN ('DISCREPANCY','REJECTED','SUBMITTED') ORDER BY t."createdAt" DESC LIMIT 100`,
          journals:
            await tx.$queryRaw`SELECT COALESCE(sum(debit),0) debit,COALESCE(sum(credit),0) credit FROM "JournalLine"`,
          banks:
            await tx.$queryRaw`SELECT b.id,b.label,COALESCE(sum(l.debit-l.credit),0) balance FROM "BankAccount" b LEFT JOIN "JournalLine" l ON l."bankAccountId"=b.id GROUP BY b.id ORDER BY b.label`,
        };
      }
      check(false, "Payment resource not found", 404);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    },
  );
}
