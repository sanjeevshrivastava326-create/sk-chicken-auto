import { db } from "@/lib/db";
import { isAdmin } from "./queries";

export type BookHit = {
  id: string;
  kind: "Shops" | "Traders" | "Receipts" | "Staff" | "Drivers";
  label: string;
  detail: string;
  href: string;
};

/** Search box for the delivery book: shops, traders, receipts, staff, drivers. */
export async function bookSearch(
  viewer: { id: string; role: string },
  raw: string,
): Promise<BookHit[]> {
  const q = raw.trim().slice(0, 80);
  if (q.length < 2) return [];
  const has = { contains: q, mode: "insensitive" as const };
  const admin = isAdmin(viewer.role);
  const number = q.toUpperCase().replace(/\s+/g, "");
  const [shops, traders, receipts, staff, drivers] = await Promise.all([
    db.customer.findMany({
      where: { OR: [{ name: has }, { mobile: has }, { code: has }] },
      select: { id: true, name: true, mobile: true, active: true },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      take: 8,
    }),
    admin
      ? db.trader.findMany({
          where: { OR: [{ name: has }, { mobile: has }] },
          select: { id: true, name: true, mobile: true },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
    /^R?\d{1,6}$/.test(number)
      ? db.deliveryReceipt.findMany({
          where: {
            number: { contains: number.replace(/^R/, ""), mode: "insensitive" },
            ...(admin ? {} : { driverId: viewer.id }),
          },
          select: { id: true, number: true, date: true, amount: true },
          orderBy: { createdAt: "desc" },
          take: 5,
        })
      : [],
    admin
      ? db.staff.findMany({
          where: { name: has },
          select: { id: true, name: true, role: true },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
    admin
      ? db.user.findMany({
          where: { role: "DRIVER", name: has },
          select: { id: true, name: true, active: true },
          orderBy: { name: "asc" },
          take: 5,
        })
      : [],
  ]);
  return [
    ...shops.map((s) => ({
      id: s.id,
      kind: "Shops" as const,
      label: s.name,
      detail: s.mobile + (s.active ? "" : " · inactive"),
      href: `/shops/${s.id}`,
    })),
    ...traders.map((t) => ({
      id: t.id,
      kind: "Traders" as const,
      label: t.name,
      detail: t.mobile,
      href: `/traders/${t.id}`,
    })),
    ...receipts.map((r) => ({
      id: r.id,
      kind: "Receipts" as const,
      label: `Receipt ${r.number}`,
      detail: `${r.date} · ₹${r.amount.toFixed(2)}`,
      href: `/receipts/${r.id}`,
    })),
    ...staff.map((s) => ({
      id: s.id,
      kind: "Staff" as const,
      label: s.name,
      detail: s.role.toLowerCase(),
      href: `/staff/${s.id}`,
    })),
    ...drivers.map((d) => ({
      id: d.id,
      kind: "Drivers" as const,
      label: d.name,
      detail: d.active ? "driver" : "driver · left",
      href: `/drivers/${d.id}`,
    })),
  ];
}
