import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { check } from "../trading/validation";
import { sum, businessDate } from "../trading/math";
type Options = {
  id?: string;
  q?: string;
  page?: number;
  from?: string;
  to?: string;
};
export async function readFinance(
  actorId: string,
  resource: string,
  o: Options = {},
) {
  return db.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      const allowed = ["OWNER", "ACCOUNTANT"].includes(actor.role);
      check(
        allowed ||
          (actor.role === "SALES" &&
            ["invoices", "customers", "customer-ledger", "ageing"].includes(
              resource,
            )),
        "Forbidden",
        403,
      );
      const page = o.page ?? 1;
      check(
        Number.isInteger(page) && page > 0 && page <= 10000,
        "Invalid page",
        422,
      );
      const take = 50,
        skip = (page - 1) * take,
        q = o.q ?? "",
        today = businessDate();
      if (resource === "catalog")
        return {
          customers: await tx.customer.findMany({
            where: { active: true },
            select: { id: true, name: true, code: true },
          }),
          suppliers: await tx.supplier.findMany({
            where: { active: true },
            select: { id: true, name: true, code: true },
          }),
          products: await tx.product.findMany({
            where: { active: true },
            select: { id: true, name: true, code: true },
          }),
          profiles: await tx.billingProfile.findMany({
            orderBy: { createdAt: "desc" },
          }),
          taxes: await tx.taxConfiguration.findMany({
            orderBy: { createdAt: "desc" },
          }),
        };
      if (resource === "customers")
        return tx.customer.findMany({
          where: { active: true },
          select: { id: true, name: true, code: true },
        });
      if (resource === "invoices") {
        const invoices = await tx.invoice.findMany({
          where: {
            ...(o.id ? { id: o.id } : {}),
            ...(q
              ? {
                  OR: [
                    { number: { contains: q, mode: "insensitive" } },
                    {
                      customerId: {
                        in: (
                          await tx.customer.findMany({
                            where: {
                              OR: [
                                { name: { contains: q, mode: "insensitive" } },
                                { code: { contains: q, mode: "insensitive" } },
                              ],
                            },
                            select: { id: true },
                          })
                        ).map((c) => c.id),
                      },
                    },
                  ],
                }
              : {}),
          },
          include: { items: true },
          orderBy: { createdAt: "desc" },
          take,
          skip,
        });
        const result = [];
        for (const i of invoices) {
          const reversed = i.journalId
            ? await tx.journalEntry.findUnique({
                where: { reversalOf: i.journalId },
              })
            : null;
          const credits = await tx.creditNote.findMany({
              where: { invoiceId: i.id },
            }),
            active = [],
            creditHistory = [];
          for (const c of credits) {
            const reversal = await tx.journalEntry.findUnique({
              where: { reversalOf: c.journalId },
            });
            if (!reversal) active.push(c);
            creditHistory.push({
              ...c,
              financialStatus: reversal ? "REVERSED" : "POSTED",
            });
          }
          const [allocation] = await tx.$queryRaw<
            { paid: Prisma.Decimal }[]
          >`SELECT paid FROM "InvoiceBalances" WHERE id=${i.id}`;
          const paid = allocation.paid;
          const net = sum(i.items.map((l) => l.net)),
            tax = sum(i.items.flatMap((l) => [l.cgst, l.sgst, l.igst, l.cess])),
            credit = sum(
              active.flatMap((c) => [c.net, c.cgst, c.sgst, c.igst, c.cess]),
            );
          result.push({
            ...i,
            postingEvidence: allowed ? i.postingEvidence : undefined,
            items: i.items.map((l) => {
              const { cost, ...safe } = l;
              return allowed ? { ...safe, cost } : safe;
            }),
            total: net.plus(tax).toFixed(2),
            net: net.toFixed(2),
            tax: tax.toFixed(2),
            credited: credit.toFixed(2),
            paid: paid.toFixed(2),
            outstanding:
              i.status === "POSTED" && !reversed
                ? net.plus(tax).minus(credit).minus(paid).toFixed(2)
                : "0.00",
            financialStatus: reversed
              ? "REVERSED"
              : i.status === "POSTED"
                ? credit.eq(net.plus(tax))
                  ? "CREDITED"
                  : net.plus(tax).minus(credit).minus(paid).lte(0)
                    ? "PAID"
                    : paid.gt(0)
                      ? "PARTIALLY_PAID"
                      : credit.gt(0)
                        ? "PARTIALLY_CREDITED"
                        : "OUTSTANDING"
                : i.status,
            credits: creditHistory,
            reversal: reversed,
            history:
              await tx.$queryRaw`SELECT a.action,a."actorId",a."createdAt",a."requestId",f.command->>'reason' AS reason FROM "AuditLog" a LEFT JOIN "FinancialOperation" f ON f."requestId"=a."requestId" WHERE a."entityType"='Finance' AND a."entityId"=${i.id} ORDER BY a."createdAt"`,
          });
        }
        return result;
      }
      if (resource === "deliveries") {
        check(o.id, "Select a customer", 422);
        return tx.$queryRaw`SELECT d.id,o.reference,p.name,p.unit,s.rate,b."invoiceReady",b."exceptionCount",b."authoritativeDelivered",b."ledgerDelivered",COALESCE((SELECT sum(a.quantity) FROM "ActiveInvoiceItems" a WHERE a."deliveryId"=d.id),0) AS billed,p.id AS "productId" FROM "DeliveryConfirmation" d JOIN "DispatchItem" x ON x.id=d."dispatchItemId" JOIN "SalesOrderItem" s ON s.id=x."orderItemId" JOIN "SalesOrder" o ON o.id=s."orderId" JOIN "Product" p ON p.id=s."productId" JOIN "DeliveryBillingReadiness" b ON b."deliveryId"=d.id WHERE o."customerId"=${o.id} ORDER BY d."deliveredAt" DESC LIMIT ${take} OFFSET ${skip}`;
      }
      if (resource === "inventory")
        return tx.$queryRaw`SELECT l.id,l.reference,p.name,p.unit,l."createdAt",r.id AS recognition,r."journalId",s.name AS supplier,COALESCE((SELECT sum(m."costAmount") FROM "StockMovement" m WHERE m."lotId"=l.id AND m."from"='EXTERNAL' AND m."to"='WAREHOUSE'),0) AS amount FROM "StockLot" l JOIN "Product" p ON p.id=l."productId" LEFT JOIN "InventoryRecognition" r ON r."lotId"=l.id AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId") LEFT JOIN "GoodsReceipt" g ON g.id=l."receiptId" LEFT JOIN "Purchase" b ON b.id=g."purchaseId" LEFT JOIN "Supplier" s ON s.id=b."supplierId" WHERE (l.reference ILIKE ${"%" + q + "%"} OR p.name ILIKE ${"%" + q + "%"}) ORDER BY l."createdAt" DESC LIMIT ${take} OFFSET ${skip}`;
      if (["customer-ledger", "supplier-ledger"].includes(resource)) {
        check(o.id, "Select a party to view its statement", 422);
        const supplier = resource === "supplier-ledger";
        const from = o.from ?? "1900-01-01",
          to = o.to ?? today;
        check(from <= to, "Invalid statement date range", 422);
        const clause = supplier
          ? Prisma.sql`l."supplierId"=${o.id}`
          : Prisma.sql`l."customerId"=${o.id}`;
        const [opening] = await tx.$queryRaw<{ amount: Prisma.Decimal }[]>(
          Prisma.sql`SELECT COALESCE(sum(l.debit-l.credit),0) amount FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE ${clause} AND j.date<${from}`,
        );
        const rows = await tx.$queryRaw<
          {
            id: string;
            date: string;
            kind: string;
            sourceId: string;
            reason: string;
            debit: Prisma.Decimal;
            credit: Prisma.Decimal;
            running: Prisma.Decimal;
          }[]
        >(
          Prisma.sql`SELECT j.id,j.date,j.kind,j."sourceId",j.reason,l.debit,l.credit,${opening.amount.toString()}::numeric + sum(l.debit-l.credit) OVER(ORDER BY j.date,j."createdAt",l.id) AS running,l."accountCode" FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE ${clause} AND j.date>=${from} AND j.date<=${to} ORDER BY j.date,j."createdAt",l.id`,
        );
        const balance = rows.at(-1)?.running ?? opening.amount;
        const [position] = await tx.$queryRaw<
          { receivable: Prisma.Decimal; advance: Prisma.Decimal }[]
        >`SELECT COALESCE(sum(CASE WHEN l."accountCode"='AR' THEN l.debit-l.credit ELSE 0 END),0) receivable,COALESCE(sum(CASE WHEN l."accountCode"='ADVANCE' THEN l.credit-l.debit ELSE 0 END),0) advance FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."customerId"=${o.id} AND j.date<=${to}`;
        return {
          receivable: supplier ? undefined : position.receivable.toFixed(2),
          advance: supplier ? undefined : position.advance.toFixed(2),
          partyId: o.id,
          from,
          to,
          opening: opening.amount.toFixed(2),
          balance: balance.toFixed(2),
          payable: supplier ? balance.negated().toFixed(2) : undefined,
          entries: rows,
        };
      }
      if (resource === "journals")
        return tx.journalEntry.findMany({
          where: {
            ...(o.id ? { id: o.id } : {}),
            ...(q
              ? {
                  OR: [
                    { sourceId: { contains: q } },
                    { reason: { contains: q, mode: "insensitive" } },
                  ],
                }
              : {}),
          },
          include: { lines: true },
          orderBy: { createdAt: "desc" },
          take,
          skip,
        });
      if (resource === "trial-balance")
        return tx.$queryRaw`SELECT a.code,a.name,a.type,COALESCE(sum(l.debit),0) debit,COALESCE(sum(l.credit),0) credit,COALESCE(sum(l.debit-l.credit),0) balance FROM "LedgerAccount" a LEFT JOIN "JournalLine" l ON l."accountCode"=a.code LEFT JOIN "JournalEntry" j ON j.id=l."entryId" WHERE j.date IS NULL OR j.date<=${o.to ?? today} GROUP BY a.code ORDER BY a.code`;
      if (resource === "ageing")
        return tx.$queryRaw`SELECT b.id,b.number,b."customerId",c.name,i."dueDate",${today}::date-i."dueDate"::date AS "daysOverdue",b.total-b.credited-b.paid AS outstanding FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id JOIN "Customer" c ON c.id=b."customerId" WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 ORDER BY i."dueDate",b.number LIMIT ${take} OFFSET ${skip}`;
      check(false, "Financial resource not found", 404);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    },
  );
}
