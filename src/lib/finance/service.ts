import { executeClosingCommand } from "../closing/service";
import { closingRoles, type ClosingCommand } from "../closing/validation";
import { executeExpenseCommand } from "../expenses/service";
import { expenseRoles, type ExpenseCommand } from "../expenses/validation";
import { journal, lines } from "./posting";
import { executePaymentCommand } from "../payments/service";
import { paymentRoles, type PaymentCommand } from "../payments/validation";
import { randomUUID, createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D, sum, businessDate, checkedQuantity } from "../trading/math";
import { check } from "../trading/validation";
import { requireInvoiceReadyDelivery } from "../trading/billing-readiness";
import {
  financialEnvelope,
  financeRoles,
  type FinanceCommand,
} from "./validation";
import { invoiceAmounts, cumulativeAllocation } from "./math";
import { enqueueNotification } from "../integrations/whatsapp/service";
type Tx = Prisma.TransactionClient;
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export async function executeFinance(actorId: string, input: unknown) {
  const e = financialEnvelope.parse(input),
    c = e.command,
    hash = createHash("sha256").update(JSON.stringify(c)).digest("hex");
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`UPDATE "TradingLock" SET revision=revision+1 WHERE id='trading'`;
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      check(financeRoles[c.type].includes(actor.role), "Forbidden", 403);
      const old = await tx.financialOperation.findUnique({
        where: { requestId: e.requestId },
      });
      if (old) {
        check(
          old.actorId === actorId && old.hash === hash,
          "Idempotency key belongs to another operation",
        );
        return old.result;
      }
      if ("date" in c)
        check(
          c.date <= businessDate(),
          "Future posting dates are not permitted",
          422,
        );
      const value = json(await command(tx, actor, c, e.requestId));
      await tx.financialOperation.create({
        data: {
          requestId: e.requestId,
          actorId,
          hash,
          command: json(c),
          result: value,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId,
          action: c.type,
          entityType: "Finance",
          entityId: String((value as { id?: string }).id ?? e.requestId),
          requestId: e.requestId,
        },
      });
      return value;
    },
    {
      maxWait: 20000,
      timeout: 30000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    },
  );
}
async function command(
  tx: Tx,
  actor: { id: string; role: string },
  c: FinanceCommand,
  key: string,
) {
  if (c.type in paymentRoles)
    return executePaymentCommand(tx, actor, c as PaymentCommand, key);
  if (c.type in expenseRoles)
    return executeExpenseCommand(tx, actor, c as ExpenseCommand, key);
  if (c.type in closingRoles)
    return executeClosingCommand(tx, actor, c as ClosingCommand, key);
  switch (c.type) {
    case "configureBilling": {
      check(
        c.registered ? !!c.gstin && !c.gstin.startsWith("00") : !c.gstin,
        "Registration and GSTIN must agree",
        422,
      );
      if (c.gstin)
        check(
          c.gstin.slice(0, 2) === c.stateCode,
          "GSTIN state must match billing state",
          422,
        );
      const { type: _, ...data } = c;
      void _;
      return tx.billingProfile.create({ data: { ...data, actorId: actor.id } });
    }
    case "configureTax": {
      check(c.validFrom <= c.validTo, "Invalid tax validity period", 422);
      const rates = [c.cgst, c.sgst, c.igst, c.cess];
      check(sum(rates).lte(100), "Invalid total tax percentage", 422);
      check(
        c.mode === "GST_INTRA"
          ? D(c.cgst).eq(c.sgst) && D(c.igst).isZero()
          : c.mode === "GST_INTER"
            ? D(c.cgst).plus(c.sgst).isZero()
            : sum(rates).isZero(),
        "Tax components conflict with document mode",
        422,
      );
      check(
        c.mode === "UNREGISTERED" || /^\d{4,8}$/.test(c.hsn),
        "Supply classification is required",
        422,
      );
      const { type: _, ...data } = c;
      void _;
      return tx.taxConfiguration.create({
        data: { ...data, actorId: actor.id },
      });
    }
    case "draftInvoice": {
      const customer = await tx.customer.findUnique({
          where: { id: c.customerId },
        }),
        profile = await tx.billingProfile.findUnique({
          where: { id: c.profileId },
        });
      check(
        customer?.active && profile,
        "Active customer and billing profile required",
        422,
      );
      check(c.dueDate >= c.date, "Due date precedes invoice date", 422);
      check(
        (c.mode === "UNREGISTERED") !== profile.registered,
        "Document mode conflicts with seller registration",
        422,
      );
      check(
        c.mode !== "GST_INTRA" || c.stateCode === profile.stateCode,
        "Intra-state supply must match seller state",
        422,
      );
      check(
        c.mode !== "GST_INTER" || c.stateCode !== profile.stateCode,
        "Inter-state supply requires a different state",
        422,
      );
      check(
        new Set(c.items.map((i) => i.deliveryId)).size === c.items.length,
        "Duplicate delivery lines",
        422,
      );
      const invoice = await tx.invoice.create({
        data: {
          customerId: customer.id,
          profileId: profile.id,
          date: c.date,
          dueDate: c.dueDate,
          stateCode: c.stateCode,
          mode: c.mode,
          reason: c.reason,
          actorId: actor.id,
          snapshot: json({
            seller: profile,
            customer: {
              name: customer.name,
              address: customer.billingAddress,
              gstin: customer.gstin,
              mobile: customer.mobile,
            },
          }),
        },
      });
      for (const item of c.items) {
        const gate = await requireInvoiceReadyDelivery(tx, item.deliveryId);
        const d = await tx.deliveryConfirmation.findUniqueOrThrow({
            where: { id: item.deliveryId },
            include: {
              dispatchItem: {
                include: { item: { include: { product: true, order: true } } },
              },
            },
          }),
          source = d.dispatchItem.item;
        check(
          source.order.customerId === customer.id,
          "Delivery belongs to another customer",
          422,
        );
        check(
          c.date >= businessDate(d.deliveredAt),
          "Invoice cannot predate delivery",
          422,
        );
        const qty = checkedQuantity(source.product.unit, item.quantity);
        const billed = await billedDelivery(tx, d.id);
        check(
          qty.plus(billed.quantity).lte(gate.authoritativeDelivered!),
          "Quantity exceeds unbilled verified delivery",
          422,
        );
        const tax = await tx.taxConfiguration.findUnique({
          where: { id: item.taxId },
        });
        check(
          tax &&
            tax.productId === source.productId &&
            tax.mode === c.mode &&
            c.date >= tax.validFrom &&
            c.date <= tax.validTo,
          "Select a valid product tax configuration",
          422,
        );
        const amount = invoiceAmounts(
          item.quantity,
          source.rate.toFixed(2),
          item.discount,
          {
            cgst: tax.cgst.toString(),
            sgst: tax.sgst.toString(),
            igst: tax.igst.toString(),
            cess: tax.cess.toString(),
          },
        );
        const { total: _, ...values } = amount;
        void _;
        await tx.invoiceItem.create({
          data: {
            invoiceId: invoice.id,
            deliveryId: d.id,
            taxId: tax.id,
            quantity: qty,
            rate: source.rate,
            discount: item.discount,
            ...values,
            snapshot: json({
              product: {
                name: source.product.name,
                code: source.product.code,
                unit: source.product.unit,
              },
              order: source.order.reference,
              deliveryAddress: source.order.deliveryAddress,
              tax,
              readiness: gate,
            }),
          },
        });
      }
      return tx.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
        include: { items: true },
      });
    }
    case "postInvoice": {
      const invoice = await tx.invoice.findUnique({
        where: { id: c.id },
        include: { items: true },
      });
      check(invoice?.status === "DRAFT", "Only a draft may be posted");
      for (const line of invoice.items) {
        const gate = await requireInvoiceReadyDelivery(tx, line.deliveryId),
          b = await billedDelivery(tx, line.deliveryId);
        check(
          b.quantity.plus(line.quantity).lte(gate.authoritativeDelivered!),
          "Delivery already invoiced or over-invoiced",
        );
        const [cost] = await tx.$queryRaw<
          { total: Prisma.Decimal }[]
        >`SELECT COALESCE(sum(CASE WHEN m."to"='DELIVERED' THEN m."costAmount" ELSE 0 END)-sum(CASE WHEN m."from"='DELIVERED' THEN m."costAmount" ELSE 0 END),0) total FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=${line.deliveryId}`;
        const unrecognised = await tx.$queryRaw<
          { id: string }[]
        >`SELECT m."lotId" id FROM "StockMovement" m JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" WHERE d.id=${line.deliveryId} AND m."to"='DELIVERED' AND NOT EXISTS(SELECT 1 FROM "InventoryRecognition" r WHERE r."lotId"=m."lotId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId")) LIMIT 1`;
        check(
          !unrecognised.length,
          "Recognise the delivery's source inventory costs before posting",
        );
        await tx.invoiceItem.update({
          where: { id: line.id },
          data: {
            cost: cumulativeAllocation(
              cost.total.toString(),
              gate.authoritativeDelivered!.toString(),
              b.quantity.toString(),
              line.quantity.toString(),
              b.cost.toString(),
            ),
          },
        });
      }
      const j = await journal(
        tx,
        actor.id,
        key,
        "INVOICE",
        invoice.id,
        invoice.date,
        invoice.reason,
        "Verified delivery gate; invoice " + invoice.id,
      );
      const posted = await tx.invoice.update({
        where: { id: invoice.id },
        data: {
          status: "POSTED",
          number: "PENDING",
          postedAt: new Date(),
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      await enqueueNotification(
        tx,
        "INVOICE_NOTIFICATION",
        invoice.customerId,
        "Invoice",
        invoice.id,
        "INVOICE_NOTIFICATION:" + invoice.id,
      );
      return posted;
    }
    case "cancelInvoice": {
      const draft = await tx.invoice.findUnique({ where: { id: c.id } });
      check(draft?.status === "DRAFT", "Only a draft can be cancelled");
      return tx.invoice.update({
        where: { id: c.id },
        data: { status: "CANCELLED" },
      });
    }
    case "recogniseInventory": {
      const lot = await tx.stockLot.findUnique({
        where: { id: c.lotId },
        include: {
          receipt: { include: { item: { include: { purchase: true } } } },
        },
      });
      check(lot, "Stock lot not found", 404);
      check(
        !(
          await tx.$queryRaw<
            { id: string }[]
          >`SELECT r.id FROM "InventoryRecognition" r WHERE r."lotId"=${lot.id} AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId")`
        )[0],
        "Inventory already recognised; reverse the original posting before re-recognition",
      );
      check(
        lot.receipt || actor.role === "OWNER",
        "Only Owner may recognise opening stock",
        403,
      );
      check(
        c.date >= businessDate(lot.createdAt),
        "Recognition cannot predate source receipt",
        422,
      );
      const amount =
        (
          await tx.stockMovement.aggregate({
            where: { lotId: lot.id, from: "EXTERNAL", to: "WAREHOUSE" },
            _sum: { costAmount: true },
          })
        )._sum.costAmount ?? D(0);
      const id = randomUUID(),
        j = await journal(
          tx,
          actor.id,
          key,
          "PURCHASE",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
      const r = await tx.inventoryRecognition.create({
        data: {
          id,
          lotId: lot.id,
          supplierId: lot.receipt?.item.purchase.supplierId,
          amount,
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      return r;
    }
    case "openingBalance": {
      check(
        Boolean(c.customerId) !== Boolean(c.supplierId),
        "Select exactly one customer or supplier",
        422,
      );
      check(D(c.amount).gt(0), "Opening amount must be positive", 422);
      const id = randomUUID(),
        j = await journal(
          tx,
          actor.id,
          key,
          "OPENING",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
      const r = await tx.openingBalance.create({
        data: {
          id,
          customerId: c.customerId,
          supplierId: c.supplierId,
          reference: c.reference,
          amount: c.amount,
          side: c.side,
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      return r;
    }
    case "creditInvoice": {
      const invoice = await tx.invoice.findUnique({
        where: { id: c.invoiceId },
        include: { items: true },
      });
      check(
        invoice?.status === "POSTED" && invoice.journalId,
        "Posted invoice required",
      );
      check(
        !(await tx.journalEntry.findUnique({
          where: { reversalOf: invoice.journalId },
        })),
        "Invoice reversed",
      );
      check(c.date >= invoice.date, "Credit cannot predate invoice", 422);
      const total = {
        net: sum(invoice.items.map((l) => l.net)),
        cgst: sum(invoice.items.map((l) => l.cgst)),
        sgst: sum(invoice.items.map((l) => l.sgst)),
        igst: sum(invoice.items.map((l) => l.igst)),
        cess: sum(invoice.items.map((l) => l.cess)),
      };
      const [used] = await tx.$queryRaw<
        {
          net: Prisma.Decimal;
          cgst: Prisma.Decimal;
          sgst: Prisma.Decimal;
          igst: Prisma.Decimal;
          cess: Prisma.Decimal;
        }[]
      >`SELECT COALESCE(sum(c.net),0) net,COALESCE(sum(c.cgst),0) cgst,COALESCE(sum(c.sgst),0) sgst,COALESCE(sum(c.igst),0) igst,COALESCE(sum(c.cess),0) cess FROM "CreditNote" c WHERE c."invoiceId"=${invoice.id} AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=c."journalId")`;
      check(
        D(c.net).gt(0) && used.net.plus(c.net).lte(total.net),
        "Credit exceeds remaining invoice value",
        422,
      );
      const tax = (component: "cgst" | "sgst" | "igst" | "cess") =>
        cumulativeAllocation(
          total[component].toString(),
          total.net.toString(),
          used.net.toString(),
          c.net,
          used[component].toString(),
        );
      const id = randomUUID(),
        j = await journal(
          tx,
          actor.id,
          key,
          "CREDIT",
          id,
          c.date,
          c.reason,
          c.evidence,
        );
      const note = await tx.creditNote.create({
        data: {
          id,
          invoiceId: invoice.id,
          number: "PENDING",
          net: c.net,
          cgst: tax("cgst"),
          sgst: tax("sgst"),
          igst: tax("igst"),
          cess: tax("cess"),
          journalId: j.id,
        },
      });
      await lines(tx, j.id);
      return note;
    }
    case "reverseJournal": {
      const original = await tx.journalEntry.findUnique({
        where: { id: c.id },
      });
      check(
        original && original.kind !== "REVERSAL",
        "Original posting required",
        422,
      );
      check(
        !(await tx.journalEntry.findUnique({ where: { reversalOf: c.id } })),
        "Posting already reversed",
      );
      check(c.date >= original.date, "Reversal cannot predate original", 422);
      const j = await journal(
        tx,
        actor.id,
        key,
        "REVERSAL",
        original.id,
        c.date,
        c.reason,
        c.evidence,
        original.id,
      );
      await lines(tx, j.id);
      return j;
    }
  }
}
export async function billedDelivery(tx: Tx, id: string) {
  const [result] = await tx.$queryRaw<
    { quantity: Prisma.Decimal; cost: Prisma.Decimal }[]
  >`SELECT COALESCE(sum(quantity),0) quantity,COALESCE(sum(cost),0) cost FROM "ActiveInvoiceItems" WHERE "deliveryId"=${id}`;
  return result;
}
