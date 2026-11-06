import { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { check } from "../trading/validation";
export async function readExpenses(
  actorId: string,
  resource: string,
  o: {
    id?: string;
    q?: string;
    category?: string;
    status?: string;
    page?: number;
  } = {},
) {
  return db.$transaction(
    async (tx) => {
      const a = await tx.user.findUnique({ where: { id: actorId } });
      check(a?.active, "Unauthorised", 401);
      const admin = ["OWNER", "ACCOUNTANT"].includes(a.role);
      const page = o.page ?? 1;
      check(
        Number.isInteger(page) && page > 0 && page <= 10000,
        "Invalid page",
        422,
      );
      if (resource === "catalog")
        return {
          denominations: await tx.cashDenomination.findMany({
            select: { value: true },
          }),
          categories:
            await tx.$queryRaw`SELECT c.* FROM "ExpenseCategory" c WHERE active AND version=(SELECT max(version) FROM "ExpenseCategory" x WHERE x.code=c.code) ORDER BY name`,
          users: await tx.user.findMany({
            where: {
              active: true,
              id: { not: "system-payment-gateway" },
              ...(admin ? {} : { id: actorId }),
            },
            select: { id: true, name: true },
          }),
          banks: admin
            ? await tx.bankAccount.findMany({
                select: { id: true, label: true },
              })
            : [],
          trips: await tx.trip.findMany({
            where: admin ? {} : { driverId: actorId },
            select: { id: true, reference: true, vehicle: true },
          }),
          suppliers: admin
            ? await tx.supplier.findMany({ select: { id: true, name: true } })
            : [],
        };
      if (resource === "expenses")
        return tx.$queryRaw(
          Prisma.sql`SELECT e.*,c.name category,u.name employee,(SELECT COALESCE(jsonb_agg(v ORDER BY v.sequence),'[]'::jsonb) FROM "ExpenseEvent" v WHERE v."expenseId"=e.id) events,(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',f.id,'filename',f.filename,'sha256',f.sha256)),'[]'::jsonb) FROM "ExpenseAttachment" f WHERE f."expenseId"=e.id) attachments,(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',r.id,'amount',r.amount,'journalId',r."journalId",'reversed',EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId"))),'[]'::jsonb) FROM "EmployeeReimbursement" r WHERE r."expenseId"=e.id) reimbursements FROM "ExpenseState" e JOIN "ExpenseCategory" c ON c.id=e."categoryId" JOIN "User" u ON u.id=e."paidById" WHERE ${admin ? Prisma.sql`true` : Prisma.sql`(e."creatorId"=${actorId} OR e."paidById"=${actorId})`} AND ${o.id ? Prisma.sql`e.id=${o.id}` : Prisma.sql`true`} AND ${o.category ? Prisma.sql`e."categoryId"=${o.category}` : Prisma.sql`true`} AND ${o.status ? Prisma.sql`e.status=${o.status}` : Prisma.sql`true`} AND (e.reference ILIKE ${"%" + (o.q ?? "") + "%"} OR e.description ILIKE ${"%" + (o.q ?? "") + "%"}) ORDER BY e."createdAt" DESC LIMIT 50 OFFSET ${(page - 1) * 50}`,
        );
      if (resource === "reimbursements")
        return tx.$queryRaw(
          Prisma.sql`SELECT e.id,e.reference,e."paidById",u.name employee,e.amount,e.amount-COALESCE((SELECT sum(r.amount) FROM "EmployeeReimbursement" r WHERE r."expenseId"=e.id AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId")),0) outstanding FROM "ExpenseState" e JOIN "User" u ON u.id=e."paidById" WHERE e.status='POSTED' AND e.source='PERSONAL' AND ${admin ? Prisma.sql`true` : Prisma.sql`e."paidById"=${actorId}`} ORDER BY e.date DESC`,
        );
      check(false, "Expense resource not found", 404);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 30000,
    },
  );
}
