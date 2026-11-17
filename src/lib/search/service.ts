import { db } from "@/lib/db";
import { check } from "@/lib/trading/validation";

export type SearchHit = {
  id: string;
  kind: "Customers" | "Products" | "Orders" | "Invoices";
  label: string;
  detail: string;
  href: string;
};

// One read-only lookup for the command palette. Mirrors list-endpoint access:
// trading roles see customers/products/orders; invoices only for roles that can
// open the finance invoices screen. Drivers get nothing.
export async function globalSearch(
  actorId: string,
  raw: string,
): Promise<SearchHit[]> {
  const q = raw.trim();
  check(q.length >= 2 && q.length <= 80, "Search 2-80 characters", 422);
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(actor?.active, "Unauthorised", 401);
  const trading = ["OWNER", "SALES", "ACCOUNTANT"].includes(actor.role);
  if (!trading) return [];
  const has = { contains: q, mode: "insensitive" as const };
  const take = 5;
  const named = await db.customer.findMany({
    where: { name: has },
    select: { id: true },
    take: 50,
  });
  const [customers, products, orders, invoices] = await Promise.all([
    db.customer.findMany({
      where: { OR: [{ name: has }, { code: has }, { mobile: has }] },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
      take,
    }),
    db.product.findMany({
      where: { OR: [{ name: has }, { code: has }] },
      select: { id: true, name: true, code: true, unit: true },
      orderBy: { name: "asc" },
      take,
    }),
    db.salesOrder.findMany({
      where: { OR: [{ reference: has }, { customer: { name: has } }] },
      select: {
        id: true,
        reference: true,
        status: true,
        customer: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
    }),
    db.invoice.findMany({
      where: {
        status: "POSTED",
        OR: [{ number: has }, { customerId: { in: named.map((c) => c.id) } }],
      },
      select: { id: true, number: true, date: true, customerId: true },
      orderBy: { date: "desc" },
      take,
    }),
  ]);
  const invoiceCustomers = new Map(
    (
      await db.customer.findMany({
        where: { id: { in: invoices.map((i) => i.customerId) } },
        select: { id: true, name: true },
      })
    ).map((c) => [c.id, c.name]),
  );
  return [
    ...customers.map((c) => ({
      id: c.id,
      kind: "Customers" as const,
      label: c.name,
      detail: c.code,
      href: "/customers?id=" + encodeURIComponent(c.id),
    })),
    ...products.map((p) => ({
      id: p.id,
      kind: "Products" as const,
      label: p.name,
      detail: [p.code, p.unit].join(" · "),
      href: "/products?id=" + encodeURIComponent(p.id),
    })),
    ...orders.map((o) => ({
      id: o.id,
      kind: "Orders" as const,
      label: o.reference,
      detail: [o.customer.name, o.status].join(" · "),
      href: "/orders?id=" + encodeURIComponent(o.id),
    })),
    ...invoices.map((i) => ({
      id: i.id,
      kind: "Invoices" as const,
      label: i.number ?? "Invoice",
      detail: [invoiceCustomers.get(i.customerId), i.date]
        .filter(Boolean)
        .join(" · "),
      href: "/finance/invoices?id=" + encodeURIComponent(i.id),
    })),
  ];
}
