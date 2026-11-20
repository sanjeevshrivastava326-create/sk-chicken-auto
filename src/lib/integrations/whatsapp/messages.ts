import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { D } from "../../trading/math";
import { documentUrl } from "../documents";
import { shopDue } from "../../book/queries";

export const KINDS = [
  "ORDER_CONFIRMATION",
  "INVOICE_NOTIFICATION",
  "PAYMENT_CONFIRMATION",
  "OUTSTANDING_REMINDER",
  "DELIVERY_NOTIFICATION",
  "CUSTOMER_STATEMENT",
  "PAYMENT_LINK",
  "DELIVERY_RECEIPT",
] as const;
export type Kind = (typeof KINDS)[number];
// Positional template variables {{1}}..{{n}}; the approved Meta template must use this order.
export const TEMPLATE_VARIABLES: Record<Kind, string[]> = {
  ORDER_CONFIRMATION: [
    "customer_name",
    "order_reference",
    "items",
    "delivery_date",
  ],
  INVOICE_NOTIFICATION: [
    "customer_name",
    "invoice_number",
    "invoice_amount",
    "due_date",
    "document_link",
  ],
  PAYMENT_CONFIRMATION: [
    "customer_name",
    "amount",
    "payment_reference",
    "invoice_reference",
    "outstanding",
  ],
  OUTSTANDING_REMINDER: [
    "customer_name",
    "outstanding",
    "invoice_number",
    "due_date",
    "payment_link",
  ],
  DELIVERY_NOTIFICATION: [
    "customer_name",
    "order_reference",
    "delivery_status",
    "quantity",
  ],
  CUSTOMER_STATEMENT: [
    "customer_name",
    "outstanding",
    "open_invoices",
    "statement_link",
  ],
  PAYMENT_LINK: [
    "customer_name",
    "amount",
    "invoice_reference",
    "payment_link",
    "expires",
  ],
  DELIVERY_RECEIPT: [
    "customer_name",
    "receipt_number",
    "details",
    "paid",
    "balance",
    "receipt_link",
  ],
};
export class SourceMismatch extends Error {}
type Row = Record<string, unknown>;
const inr = (v: Prisma.Decimal | string | number) =>
  "INR " + D(String(v)).toFixed(2);
const qty = (v: Prisma.Decimal | string | number) =>
  D(String(v)).toDecimalPlaces(3).toString();
// WhatsApp text parameters cannot contain newlines/tabs or long space runs.
export const clean = (v: string) =>
  v
    .replace(/[\r\n\t]+/g, " ")
    .replace(/ {2,}/g, " ")
    .trim()
    .slice(0, 900) || "-";
const noLink = "Ask SK Chicken for a copy";

async function outstanding(customerId: string) {
  const [r] = await db.$queryRaw<
    { open: Prisma.Decimal | null; n: number }[]
  >`SELECT sum(total-credited-paid) open,count(*)::int n FROM "InvoiceBalances" WHERE "customerId"=${customerId} AND status='POSTED' AND NOT reversed AND total-credited-paid>0`;
  return { open: D(r?.open ?? 0), count: r?.n ?? 0 };
}
async function invoiceBalance(id: string) {
  const [b] = await db.$queryRaw<
    Row[]
  >`SELECT b.*,(b.total-b.credited-b.paid) open FROM "InvoiceBalances" b WHERE id=${id}`;
  return b as
    | {
        customerId: string;
        number: string;
        total: Prisma.Decimal;
        open: Prisma.Decimal;
        status: string;
        reversed: boolean;
      }
    | undefined;
}

// Builds variables from the source record at send time. The source must belong to
// the outbox customer, so one customer's data can never reach another customer.
export async function buildMessage(o: {
  kind: string;
  customerId: string;
  sourceType: string;
  sourceId: string;
}) {
  const customer = await db.customer.findUniqueOrThrow({
    where: { id: o.customerId },
  });
  const own = (customerId: string | undefined | null) => {
    if (customerId !== o.customerId)
      throw new SourceMismatch(
        "Notification source does not belong to this customer",
      );
  };
  const v: Record<string, string> = { customer_name: customer.name };
  let document: { link: string; filename: string } | undefined;
  switch (o.kind as Kind) {
    case "ORDER_CONFIRMATION": {
      const order = await db.salesOrder.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      own(order.customerId);
      const items = await db.salesOrderItem.findMany({
        where: { orderId: order.id, voided: false },
      });
      const products = new Map(
        (
          await db.product.findMany({
            where: { id: { in: items.map((i) => i.productId) } },
          })
        ).map((p) => [p.id, p]),
      );
      v.order_reference = order.reference;
      v.items = items
        .map(
          (i) =>
            `${products.get(i.productId)?.name ?? "Item"} ${qty(i.quantity)} ${products.get(i.productId)?.unit ?? ""} @ ${inr(i.rate)}`,
        )
        .join("; ");
      v.delivery_date = order.deliveryDate;
      break;
    }
    case "INVOICE_NOTIFICATION": {
      const inv = await db.invoice.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      own(inv.customerId);
      const b = await invoiceBalance(inv.id);
      const link = documentUrl("inv", inv.id);
      v.invoice_number = inv.number ?? "-";
      v.invoice_amount = inr(b?.total ?? 0);
      v.due_date = inv.dueDate;
      v.document_link = link ?? noLink;
      if (link)
        document = {
          link,
          filename:
            (inv.number ?? "invoice").replace(/[^A-Za-z0-9_-]/g, "-") + ".pdf",
        };
      break;
    }
    case "PAYMENT_CONFIRMATION": {
      if (o.sourceType === "DuePayment") {
        const d = await db.duePayment.findUniqueOrThrow({
          where: { id: o.sourceId },
        });
        own(d.customerId);
        const parts = [
          D(d.cash).gt(0) ? "Cash " + inr(d.cash) : "",
          D(d.upi).gt(0) ? "UPI " + inr(d.upi) : "",
        ].filter(Boolean);
        v.amount = inr(D(d.cash).plus(d.upi)) + " (" + parts.join(", ") + ")";
        v.payment_reference = d.number;
        v.invoice_reference = "Previous dues";
        v.outstanding = inr(await shopDue(d.customerId));
        break;
      }
      const p = await db.payment.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      own(p.customerId);
      const allocs = await db.$queryRaw<
        { number: string }[]
      >`SELECT i.number FROM "ActiveAllocations" a JOIN "Invoice" i ON i.id=a."invoiceId" WHERE a."paymentId"=${p.id} ORDER BY i.number`;
      v.amount = inr(p.amount);
      v.payment_reference = p.reference;
      v.invoice_reference =
        allocs.map((a) => a.number).join(", ") || "On account";
      v.outstanding = inr((await outstanding(p.customerId)).open);
      break;
    }
    case "OUTSTANDING_REMINDER": {
      const b = await invoiceBalance(o.sourceId);
      own(b?.customerId);
      const [link] = await db.$queryRaw<
        { shortUrl: string }[]
      >`SELECT "shortUrl" FROM "PaymentLinkState" WHERE "invoiceId"=${o.sourceId} AND status IN ('CREATED','PARTIALLY_PAID') AND "expiresAt">now() ORDER BY "createdAt" DESC LIMIT 1`;
      const inv = await db.invoice.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      v.outstanding = inr(b!.open);
      v.invoice_number = b!.number;
      v.due_date = inv.dueDate;
      v.payment_link = link?.shortUrl ?? "Contact SK Chicken to pay";
      break;
    }
    case "DELIVERY_NOTIFICATION": {
      if (o.sourceType === "Delivery") {
        const d = await db.deliveryConfirmation.findUniqueOrThrow({
          where: { id: o.sourceId },
        });
        const di = await db.dispatchItem.findUniqueOrThrow({
          where: { id: d.dispatchItemId },
        });
        const item = await db.salesOrderItem.findUniqueOrThrow({
          where: { id: di.orderItemId },
        });
        const order = await db.salesOrder.findUniqueOrThrow({
          where: { id: item.orderId },
        });
        own(order.customerId);
        const product = await db.product.findUniqueOrThrow({
          where: { id: item.productId },
        });
        v.order_reference = order.reference;
        v.delivery_status = D(d.delivered).gt(0)
          ? "Delivered"
          : "Not delivered";
        v.quantity = `${qty(d.delivered)} ${product.unit}${d.measuredWeightKg ? " (" + qty(d.measuredWeightKg) + " kg)" : ""}; acknowledged: ${d.acknowledgement}`;
      } else {
        const [dispatchId, orderId] = o.sourceId.split(":");
        const order = await db.salesOrder.findUniqueOrThrow({
          where: { id: orderId },
        });
        own(order.customerId);
        const rows = await db.$queryRaw<
          { q: Prisma.Decimal; unit: string }[]
        >`SELECT sum(x.quantity) q,p.unit::text unit FROM "DispatchItem" x JOIN "SalesOrderItem" i ON i.id=x."orderItemId" JOIN "Product" p ON p.id=i."productId" WHERE x."dispatchId"=${dispatchId} AND i."orderId"=${orderId} GROUP BY p.unit`;
        v.order_reference = order.reference;
        v.delivery_status = "Dispatched";
        v.quantity = rows.map((r) => qty(r.q) + " " + r.unit).join(", ") || "-";
      }
      break;
    }
    case "CUSTOMER_STATEMENT": {
      own(o.sourceId);
      const s = await outstanding(o.customerId);
      v.outstanding = inr(s.open);
      v.open_invoices = String(s.count);
      v.statement_link = documentUrl("stmt", o.customerId) ?? noLink;
      break;
    }
    case "PAYMENT_LINK": {
      const l = await db.paymentLink.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      own(l.customerId);
      const inv = l.invoiceId
        ? await db.invoice.findUnique({ where: { id: l.invoiceId } })
        : null;
      v.amount = inr(l.amount);
      v.invoice_reference = inv?.number ?? "Outstanding balance";
      v.payment_link = l.shortUrl;
      v.expires = l.expiresAt.toISOString().slice(0, 10);
      break;
    }
    case "DELIVERY_RECEIPT": {
      const r = await db.deliveryReceipt.findUniqueOrThrow({
        where: { id: o.sourceId },
      });
      own(r.customerId);
      const paid = [
        D(r.cash).gt(0) ? "Cash " + inr(r.cash) : "",
        D(r.upi).gt(0) ? "UPI " + inr(r.upi) : "",
      ].filter(Boolean);
      v.receipt_number = r.number + " (" + r.date + ")";
      v.details = `${qty(r.kg)} kg x ${inr(r.rate)} = ${inr(r.amount)}`;
      v.paid = paid.length ? paid.join(", ") : "Nothing (pay later)";
      v.balance = inr(await shopDue(r.customerId));
      v.receipt_link = documentUrl("rcpt", r.id) ?? noLink;
      break;
    }
  }
  const names = TEMPLATE_VARIABLES[o.kind as Kind];
  return {
    values: Object.fromEntries(names.map((n) => [n, clean(v[n] ?? "-")])),
    parameters: names.map((n) => clean(v[n] ?? "-")),
    document,
  };
}
