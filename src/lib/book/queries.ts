import { Prisma } from "@/generated/prisma/client";
import type { PrismaClient } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { cashInHand, salaryBalance, shrinkage, type Num } from "./math";

// Read side of the delivery book. Drivers only ever see their own receipts,
// expenses and cash; shops (names, rates, dues) are visible to every role.
type Client = PrismaClient | Prisma.TransactionClient;
export const isAdmin = (role: string) => ["OWNER", "ACCOUNTANT"].includes(role);
const D = (v: Num | null | undefined) => new Prisma.Decimal(v ?? 0);

export async function shopDue(customerId: string, c: Client = db) {
  const [r] = await c.$queryRaw<{ due: Prisma.Decimal }[]>`
    SELECT c."openingDue"
      + COALESCE((SELECT sum(amount-cash-upi) FROM "DeliveryReceipt" r WHERE r."customerId"=c.id AND r."cancelledAt" IS NULL),0)
      - COALESCE((SELECT sum(cash+upi) FROM "DuePayment" p WHERE p."customerId"=c.id AND p."cancelledAt" IS NULL),0) AS due
    FROM "Customer" c WHERE c.id=${customerId}`;
  return D(r?.due);
}

export type Shop = {
  id: string;
  code: string;
  name: string;
  mobile: string;
  whatsapp: string | null;
  address: string;
  active: boolean;
  openingDue: string;
  rate: string | null;
  due: string;
  lastDelivery: string | null;
  whatsappConsent: boolean;
  traderId: string | null;
  trader: string | null;
  weeklyBill: boolean;
};
export async function listShops(
  opts: { q?: string; activeOnly?: boolean; id?: string; traderId?: string } = {},
  c: Client = db,
): Promise<Shop[]> {
  const q = opts.q?.trim() ? `%${opts.q.trim()}%` : null;
  const rows = await c.$queryRaw<
    (Omit<Shop, "rate" | "due" | "openingDue"> & {
      rate: Prisma.Decimal | null;
      due: Prisma.Decimal;
      openingDue: Prisma.Decimal;
    })[]
  >`
    SELECT c.id,c.code,c.name,c.mobile,c.whatsapp,c."billingAddress" AS address,c.active,c."openingDue",
      c."traderId",c."weeklyBill",(SELECT t.name FROM "Trader" t WHERE t.id=c."traderId") AS trader,
      -- Rates change by shop and by day: suggest the newest of the owner's
      -- set rate and the rate on this shop's last receipt.
      (SELECT x.rate FROM (
         SELECT s.rate,s."createdAt" FROM "ShopRate" s WHERE s."customerId"=c.id
         UNION ALL
         SELECT r.rate,r."createdAt" FROM "DeliveryReceipt" r WHERE r."customerId"=c.id AND r."cancelledAt" IS NULL
       ) x ORDER BY x."createdAt" DESC LIMIT 1) AS rate,
      c."openingDue"
        + COALESCE((SELECT sum(amount-cash-upi) FROM "DeliveryReceipt" r WHERE r."customerId"=c.id AND r."cancelledAt" IS NULL),0)
        - COALESCE((SELECT sum(cash+upi) FROM "DuePayment" p WHERE p."customerId"=c.id AND p."cancelledAt" IS NULL),0) AS due,
      (SELECT max(date) FROM "DeliveryReceipt" r WHERE r."customerId"=c.id AND r."cancelledAt" IS NULL) AS "lastDelivery",
      COALESCE((SELECT status='OPTED_IN' FROM "CurrentMessagingConsent" m WHERE m."customerId"=c.id),false) AS "whatsappConsent"
    FROM "Customer" c
    WHERE (${opts.id ?? null}::text IS NULL OR c.id=${opts.id ?? null})
      AND (${opts.traderId ?? null}::text IS NULL OR c."traderId"=${opts.traderId ?? null})
      -- A trader's own account (trader receipts) is not a shop.
      AND (${opts.id ?? null}::text IS NOT NULL OR NOT c."traderAccount")
      AND (${!!opts.activeOnly}::boolean = false OR c.active)
      AND (${q}::text IS NULL OR c.name ILIKE ${q} OR c.mobile ILIKE ${q} OR c.code ILIKE ${q})
    ORDER BY c.active DESC, c.name
    LIMIT 5000`;
  return rows.map((r) => ({
    ...r,
    rate: r.rate === null ? null : D(r.rate).toFixed(2),
    due: D(r.due).toFixed(2),
    openingDue: D(r.openingDue).toFixed(2),
  }));
}

export type Receipt = {
  id: string;
  number: string;
  date: string;
  customerId: string;
  shop: string;
  driverId: string;
  driver: string;
  kg: string;
  rate: string;
  shopRate: string | null;
  amount: string;
  cash: string;
  upi: string;
  upiRef: string;
  due: string;
  signedBy: string;
  vehicle: string;
  birds: number | null;
  /** Trader receipts: where the trader took it, and the receipt it is part of. */
  deliveredAt: string;
  batch: string | null;
  traderId: string | null;
  paperSigned: boolean;
  hasSignature: boolean;
  hasPaperPhoto: boolean;
  enteredBy: string | null;
  note: string;
  confirmedAt: string | null;
  confirmedVia: string | null;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
  whatsapp: string | null;
};
const receiptRow = (r: Record<string, unknown>): Receipt => {
  const amount = D(r.amount as Prisma.Decimal);
  return {
    id: String(r.id),
    number: String(r.number),
    date: String(r.date),
    customerId: String(r.customerId),
    shop: String(r.shop),
    driverId: String(r.driverId),
    driver: String(r.driver),
    kg: D(r.kg as Prisma.Decimal).toString(),
    rate: D(r.rate as Prisma.Decimal).toFixed(2),
    shopRate:
      r.shopRate == null ? null : D(r.shopRate as Prisma.Decimal).toFixed(2),
    amount: amount.toFixed(2),
    cash: D(r.cash as Prisma.Decimal).toFixed(2),
    upi: D(r.upi as Prisma.Decimal).toFixed(2),
    upiRef: String(r.upiRef ?? ""),
    due: amount
      .minus(r.cash as Prisma.Decimal)
      .minus(r.upi as Prisma.Decimal)
      .toFixed(2),
    signedBy: String(r.signedBy),
    vehicle: String(r.vehicle ?? ""),
    birds: r.birds == null ? null : Number(r.birds),
    deliveredAt: String(r.deliveredAt ?? ""),
    batch: r.batch == null ? null : String(r.batch),
    traderId: r.traderId == null ? null : String(r.traderId),
    paperSigned: Boolean(r.paperSigned),
    hasPaperPhoto: Boolean(r.hasPaperPhoto),
    hasSignature: Boolean(r.hasSignature),
    enteredBy:
      r.enteredById && r.enteredById !== r.driverId
        ? String(r.enteredByName)
        : null,
    note: String(r.note ?? ""),
    confirmedAt: r.confirmedAt ? (r.confirmedAt as Date).toISOString() : null,
    confirmedVia: (r.confirmedVia as string | null) ?? null,
    cancelledAt: r.cancelledAt ? (r.cancelledAt as Date).toISOString() : null,
    cancelReason: String(r.cancelReason ?? ""),
    createdAt: (r.createdAt as Date).toISOString(),
    whatsapp: (r.whatsapp as string | null) ?? null,
  };
};

export async function listReceipts(
  viewer: { id: string; role: string },
  f: {
    from?: string;
    to?: string;
    driverId?: string;
    customerId?: string;
    id?: string;
    limit?: number;
  } = {},
  c: Client = db,
) {
  const driver = isAdmin(viewer.role) ? (f.driverId ?? null) : viewer.id;
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT r.id,r.number,r.date,r."customerId",c.name AS shop,r."driverId",u.name AS driver,r.kg,r.rate,r."shopRate",
      r.amount,r.cash,r.upi,r."upiRef",r."signedBy",r.vehicle,r.birds,r."deliveredAt",r.batch,c."traderId",r."paperSigned",(r."paperPhoto" IS NOT NULL) AS "hasPaperPhoto",(r.signature IS NOT NULL) AS "hasSignature",r."enteredBy" AS "enteredById",e.name AS "enteredByName",r.note,r."confirmedAt",r."confirmedVia",r."cancelledAt",r."cancelReason",r."createdAt",
      (SELECT COALESCE(upper(s.delivery),s.status) FROM "NotificationState" s WHERE s."sourceType"='DeliveryReceipt' AND s."sourceId"=r.id ORDER BY s."createdAt" DESC LIMIT 1) AS whatsapp
    FROM "DeliveryReceipt" r JOIN "Customer" c ON c.id=r."customerId" JOIN "User" u ON u.id=r."driverId" LEFT JOIN "User" e ON e.id=r."enteredBy"
    WHERE (${f.id ?? null}::text IS NULL OR r.id=${f.id ?? null})
      AND (${driver}::text IS NULL OR r."driverId"=${driver})
      AND (${f.customerId ?? null}::text IS NULL OR r."customerId"=${f.customerId ?? null})
      AND (${f.from ?? null}::text IS NULL OR r.date>=${f.from ?? null})
      AND (${f.to ?? null}::text IS NULL OR r.date<=${f.to ?? null})
    ORDER BY r."createdAt" DESC
    LIMIT ${Math.min(f.limit ?? 200, 1000)}`;
  return rows.map(receiptRow);
}

export async function receiptSignature(id: string, c: Client = db) {
  const r = await c.deliveryReceipt.findUnique({
    where: { id },
    select: { signature: true, driverId: true },
  });
  return r;
}

export type DriverSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  receipts: number;
  kg: string;
  sales: string;
  cashCollected: string;
  upiCollected: string;
  expenses: string;
  advances: string;
  handedOver: string;
  pendingHandover: string;
  cashInHand: string;
};
/**
 * Per-driver totals for one day (or all time when no date). Cash in hand is
 * always all-time, because cash carries over between days.
 */
export async function driverSummaries(
  opts: { date?: string; driverId?: string } = {},
  c: Client = db,
): Promise<DriverSummary[]> {
  const day = opts.date ?? null;
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT u.id,u.name,u.email,u.role::text AS role,u.active,
      (SELECT count(*)::int FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL AND (${day}::text IS NULL OR r.date=${day})) AS receipts,
      (SELECT COALESCE(sum(kg),0) FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL AND (${day}::text IS NULL OR r.date=${day})) AS kg,
      (SELECT COALESCE(sum(amount),0) FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL AND (${day}::text IS NULL OR r.date=${day})) AS sales,
      (SELECT COALESCE(sum(cash),0) FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL AND (${day}::text IS NULL OR r.date=${day}))
        + (SELECT COALESCE(sum(cash),0) FROM "DuePayment" p WHERE p."collectorId"=u.id AND p."cancelledAt" IS NULL AND (${day}::text IS NULL OR p.date=${day})) AS "cashCollected",
      (SELECT COALESCE(sum(upi),0) FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL AND (${day}::text IS NULL OR r.date=${day}))
        + (SELECT COALESCE(sum(upi),0) FROM "DuePayment" p WHERE p."collectorId"=u.id AND p."cancelledAt" IS NULL AND (${day}::text IS NULL OR p.date=${day})) AS "upiCollected",
      (SELECT COALESCE(sum(amount),0) FROM "DriverExpense" e WHERE e."driverId"=u.id AND e."cancelledAt" IS NULL AND (${day}::text IS NULL OR e.date=${day})) AS expenses,
      (SELECT COALESCE(sum(amount),0) FROM "DriverCash" x WHERE x."driverId"=u.id AND x.kind='ADVANCE' AND x."cancelledAt" IS NULL AND (${day}::text IS NULL OR x.date=${day})) AS advances,
      (SELECT COALESCE(sum(amount),0) FROM "DriverCash" x WHERE x."driverId"=u.id AND x.kind='HANDOVER' AND x."confirmedAt" IS NOT NULL AND x."cancelledAt" IS NULL AND (${day}::text IS NULL OR x.date=${day})) AS "handedOver",
      (SELECT COALESCE(sum(amount),0) FROM "DriverCash" x WHERE x."driverId"=u.id AND x.kind='HANDOVER' AND x."confirmedAt" IS NULL AND x."cancelledAt" IS NULL) AS "pendingHandover",
      (SELECT COALESCE(sum(amount),0) FROM "DriverCash" x WHERE x."driverId"=u.id AND x.kind='ADVANCE' AND x."cancelledAt" IS NULL) AS "allAdvances",
      (SELECT COALESCE(sum(cash),0) FROM "DeliveryReceipt" r WHERE r."driverId"=u.id AND r."cancelledAt" IS NULL)
        + (SELECT COALESCE(sum(cash),0) FROM "DuePayment" p WHERE p."collectorId"=u.id AND p."cancelledAt" IS NULL) AS "allCollected",
      (SELECT COALESCE(sum(amount),0) FROM "DriverExpense" e WHERE e."driverId"=u.id AND e."cancelledAt" IS NULL) AS "allExpenses",
      (SELECT COALESCE(sum(amount),0) FROM "DriverCash" x WHERE x."driverId"=u.id AND x.kind='HANDOVER' AND x."confirmedAt" IS NOT NULL AND x."cancelledAt" IS NULL) AS "allHanded"
    FROM "User" u
    WHERE (${opts.driverId ?? null}::text IS NULL OR u.id=${opts.driverId ?? null})
      AND (u.role='DRIVER' OR EXISTS(SELECT 1 FROM "DeliveryReceipt" r WHERE r."driverId"=u.id))
    ORDER BY u.active DESC, u.name`;
  const m = (v: unknown) => D(v as Prisma.Decimal).toFixed(2);
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    email: String(r.email),
    role: String(r.role),
    active: Boolean(r.active),
    receipts: Number(r.receipts),
    kg: D(r.kg as Prisma.Decimal).toString(),
    sales: m(r.sales),
    cashCollected: m(r.cashCollected),
    upiCollected: m(r.upiCollected),
    expenses: m(r.expenses),
    advances: m(r.advances),
    handedOver: m(r.handedOver),
    pendingHandover: m(r.pendingHandover),
    cashInHand: cashInHand({
      advances: r.allAdvances as Prisma.Decimal,
      collected: r.allCollected as Prisma.Decimal,
      expenses: r.allExpenses as Prisma.Decimal,
      handedOver: r.allHanded as Prisma.Decimal,
    }).toFixed(2),
  }));
}

export async function driverCashInHand(driverId: string, c: Client = db) {
  const [s] = await driverSummaries({ driverId }, c);
  return D(s?.cashInHand ?? 0);
}

export type DayTotals = {
  date: string;
  receipts: number;
  kg: string;
  sales: string;
  cash: string;
  upi: string;
  newDue: string;
  duesCollected: string;
  expenses: string;
  totalDue: string;
  unconfirmed: number;
  boughtKg: string;
  shrinkage: string | null;
};
export async function dayTotals(
  date: string,
  driverId: string | null,
  c: Client = db,
): Promise<DayTotals> {
  const [r] = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT
      (SELECT count(*)::int FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId})) AS receipts,
      (SELECT COALESCE(sum(kg),0) FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId})) AS kg,
      (SELECT COALESCE(sum(amount),0) FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId})) AS sales,
      (SELECT COALESCE(sum(cash),0) FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId}))
        + (SELECT COALESCE(sum(cash),0) FROM "DuePayment" p WHERE p.date=${date} AND p."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR p."collectorId"=${driverId})) AS cash,
      (SELECT COALESCE(sum(upi),0) FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId}))
        + (SELECT COALESCE(sum(upi),0) FROM "DuePayment" p WHERE p.date=${date} AND p."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR p."collectorId"=${driverId})) AS upi,
      (SELECT COALESCE(sum(amount-cash-upi),0) FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId})) AS "newDue",
      (SELECT COALESCE(sum(cash+upi),0) FROM "DuePayment" p WHERE p.date=${date} AND p."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR p."collectorId"=${driverId})) AS "duesCollected",
      (SELECT COALESCE(sum(amount),0) FROM "DriverExpense" e WHERE e.date=${date} AND e."cancelledAt" IS NULL AND (${driverId}::text IS NULL OR e."driverId"=${driverId})) AS expenses,
      (SELECT COALESCE(sum("openingDue"),0) FROM "Customer")
        + (SELECT COALESCE(sum(amount-cash-upi),0) FROM "DeliveryReceipt" WHERE "cancelledAt" IS NULL)
        - (SELECT COALESCE(sum(cash+upi),0) FROM "DuePayment" WHERE "cancelledAt" IS NULL) AS "totalDue",
      (SELECT count(*)::int FROM "DeliveryReceipt" r WHERE r.date=${date} AND r."cancelledAt" IS NULL AND r."confirmedAt" IS NULL AND (${driverId}::text IS NULL OR r."driverId"=${driverId})) AS unconfirmed,
      (SELECT COALESCE(sum(kg),0) FROM "BookPurchase" b WHERE b.date=${date} AND b."cancelledAt" IS NULL) AS "boughtKg"`;
  const m = (v: unknown) => D(v as Prisma.Decimal).toFixed(2);
  return {
    date,
    receipts: Number(r.receipts),
    kg: D(r.kg as Prisma.Decimal).toString(),
    sales: m(r.sales),
    cash: m(r.cash),
    upi: m(r.upi),
    newDue: m(r.newDue),
    duesCollected: m(r.duesCollected),
    expenses: m(r.expenses),
    totalDue: m(r.totalDue),
    unconfirmed: Number(r.unconfirmed),
    boughtKg: D(r.boughtKg as Prisma.Decimal).toString(),
    shrinkage:
      shrinkage(r.kg as Prisma.Decimal, r.boughtKg as Prisma.Decimal)?.toFixed(
        2,
      ) ?? null,
  };
}

export type Expense = {
  id: string;
  date: string;
  driverId: string;
  driver: string;
  category: string;
  amount: string;
  note: string;
  hasPhoto: boolean;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listExpenses(
  viewer: { id: string; role: string },
  f: { driverId?: string; from?: string; to?: string; limit?: number } = {},
  c: Client = db,
): Promise<Expense[]> {
  const driver = isAdmin(viewer.role) ? (f.driverId ?? null) : viewer.id;
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT e.id,e.date,e."driverId",u.name AS driver,e.category,e.amount,e.note,(e.photo IS NOT NULL) AS "hasPhoto",e."cancelledAt",e."cancelReason",e."createdAt"
    FROM "DriverExpense" e JOIN "User" u ON u.id=e."driverId"
    WHERE (${driver}::text IS NULL OR e."driverId"=${driver})
      AND (${f.from ?? null}::text IS NULL OR e.date>=${f.from ?? null})
      AND (${f.to ?? null}::text IS NULL OR e.date<=${f.to ?? null})
    ORDER BY e."createdAt" DESC LIMIT ${Math.min(f.limit ?? 200, 1000)}`;
  return rows.map((r) => ({
    id: String(r.id),
    date: String(r.date),
    driverId: String(r.driverId),
    driver: String(r.driver),
    category: String(r.category),
    amount: D(r.amount as Prisma.Decimal).toFixed(2),
    note: String(r.note ?? ""),
    hasPhoto: Boolean(r.hasPhoto),
    cancelledAt: r.cancelledAt ? (r.cancelledAt as Date).toISOString() : null,
    cancelReason: String(r.cancelReason ?? ""),
    createdAt: (r.createdAt as Date).toISOString(),
  }));
}

export type CashEntry = {
  id: string;
  date: string;
  driverId: string;
  driver: string;
  kind: "ADVANCE" | "HANDOVER";
  amount: string;
  note: string;
  recordedBy: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listCash(
  viewer: { id: string; role: string },
  f: { driverId?: string; pendingOnly?: boolean; limit?: number } = {},
  c: Client = db,
): Promise<CashEntry[]> {
  const driver = isAdmin(viewer.role) ? (f.driverId ?? null) : viewer.id;
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT x.id,x.date,x."driverId",u.name AS driver,x.kind,x.amount,x.note,a.name AS "recordedBy",x."confirmedAt",x."cancelledAt",x."cancelReason",x."createdAt"
    FROM "DriverCash" x JOIN "User" u ON u.id=x."driverId" JOIN "User" a ON a.id=x."actorId"
    WHERE (${driver}::text IS NULL OR x."driverId"=${driver})
      AND (${!!f.pendingOnly}::boolean=false OR (x.kind='HANDOVER' AND x."confirmedAt" IS NULL AND x."cancelledAt" IS NULL))
    ORDER BY x."createdAt" DESC LIMIT ${Math.min(f.limit ?? 200, 1000)}`;
  return rows.map((r) => ({
    id: String(r.id),
    date: String(r.date),
    driverId: String(r.driverId),
    driver: String(r.driver),
    kind: r.kind as CashEntry["kind"],
    amount: D(r.amount as Prisma.Decimal).toFixed(2),
    note: String(r.note ?? ""),
    recordedBy: String(r.recordedBy),
    confirmedAt: r.confirmedAt ? (r.confirmedAt as Date).toISOString() : null,
    cancelledAt: r.cancelledAt ? (r.cancelledAt as Date).toISOString() : null,
    cancelReason: String(r.cancelReason ?? ""),
    createdAt: (r.createdAt as Date).toISOString(),
  }));
}

export type DuePaymentRow = {
  id: string;
  number: string;
  date: string;
  customerId: string;
  shop: string;
  collector: string;
  collectorId: string;
  cash: string;
  upi: string;
  upiRef: string;
  note: string;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listDuePayments(
  viewer: { id: string; role: string },
  f: { customerId?: string; from?: string; to?: string; limit?: number } = {},
  c: Client = db,
): Promise<DuePaymentRow[]> {
  const collector = isAdmin(viewer.role) ? null : viewer.id;
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT p.id,p.number,p.date,p."customerId",c.name AS shop,u.name AS collector,p."collectorId",p.cash,p.upi,p."upiRef",p.note,p."cancelledAt",p."cancelReason",p."createdAt"
    FROM "DuePayment" p JOIN "Customer" c ON c.id=p."customerId" JOIN "User" u ON u.id=p."collectorId"
    WHERE (${collector}::text IS NULL OR p."collectorId"=${collector})
      AND (${f.customerId ?? null}::text IS NULL OR p."customerId"=${f.customerId ?? null})
      AND (${f.from ?? null}::text IS NULL OR p.date>=${f.from ?? null})
      AND (${f.to ?? null}::text IS NULL OR p.date<=${f.to ?? null})
    ORDER BY p."createdAt" DESC LIMIT ${Math.min(f.limit ?? 200, 1000)}`;
  return rows.map((r) => ({
    id: String(r.id),
    number: String(r.number),
    date: String(r.date),
    customerId: String(r.customerId),
    shop: String(r.shop),
    collector: String(r.collector),
    collectorId: String(r.collectorId),
    cash: D(r.cash as Prisma.Decimal).toFixed(2),
    upi: D(r.upi as Prisma.Decimal).toFixed(2),
    upiRef: String(r.upiRef ?? ""),
    note: String(r.note ?? ""),
    cancelledAt: r.cancelledAt ? (r.cancelledAt as Date).toISOString() : null,
    cancelReason: String(r.cancelReason ?? ""),
    createdAt: (r.createdAt as Date).toISOString(),
  }));
}

/** A shop's receipts and payments in date order with a running balance. */
export async function shopStatement(customerId: string, c: Client = db) {
  const shop = (await listShops({ id: customerId }, c))[0];
  if (!shop) return null;
  const admin = { id: "", role: "OWNER" };
  const [receipts, payments] = await Promise.all([
    listReceipts(admin, { customerId, limit: 1000 }, c),
    listDuePayments(admin, { customerId, limit: 1000 }, c),
  ]);
  type Line = {
    key: string;
    date: string;
    at: string;
    kind: "RECEIPT" | "PAYMENT";
    id: string;
    number: string;
    detail: string;
    charge: string;
    paid: string;
    cancelled: boolean;
    balance?: string;
  };
  const lines: Line[] = [
    ...receipts.map((r) => ({
      key: "r" + r.id,
      date: r.date,
      at: r.createdAt,
      kind: "RECEIPT" as const,
      id: r.id,
      number: r.number,
      detail: `${r.kg} kg × ₹${r.rate} · ${r.driver}`,
      charge: r.amount,
      paid: D(r.cash).plus(r.upi).toFixed(2),
      cancelled: !!r.cancelledAt,
    })),
    ...payments.map((p) => ({
      key: "p" + p.id,
      date: p.date,
      at: p.createdAt,
      kind: "PAYMENT" as const,
      id: p.id,
      number: p.number,
      detail: `Due paid · ${p.collector}`,
      charge: "0.00",
      paid: D(p.cash).plus(p.upi).toFixed(2),
      cancelled: !!p.cancelledAt,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  let balance = D(shop.openingDue);
  for (const l of lines) {
    if (!l.cancelled) balance = balance.plus(l.charge).minus(l.paid);
    l.balance = balance.toFixed(2);
  }
  return { shop, lines: lines.reverse(), payments };
}

export async function bookAttention(c: Client = db) {
  const [r] = await c.$queryRaw<{ handovers: number; unconfirmed: number }[]>`
    SELECT (SELECT count(*)::int FROM "DriverCash" WHERE kind='HANDOVER' AND "confirmedAt" IS NULL AND "cancelledAt" IS NULL) AS handovers,
           (SELECT count(*)::int FROM "DeliveryReceipt" WHERE "confirmedAt" IS NULL AND "cancelledAt" IS NULL AND "createdAt" < now() - interval '1 day') AS unconfirmed`;
  return r ?? { handovers: 0, unconfirmed: 0 };
}

/** People the owner can enter records for: active drivers first, then himself. */
export async function entryPeople(viewer: { id: string; name: string }) {
  const drivers = await db.user.findMany({
    where: { role: "DRIVER", active: true },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return [...drivers, { id: viewer.id, name: `${viewer.name} (me)` }];
}

// ---------- Receipt settings ----------
export type Settings = {
  businessName: string;
  tagline: string;
  address: string;
  phone: string;
  upiId: string;
  upiName: string;
  bankName: string;
  accountName: string;
  accountNumber: string;
  ifsc: string;
  showBank: boolean;
  showUpiQr: boolean;
  footer: string;
  paymentTerms: string;
  theme: string;
};
export const DEFAULT_SETTINGS: Settings = {
  businessName: "SK Chicken",
  tagline: "",
  address: "",
  phone: "",
  upiId: "",
  upiName: "",
  bankName: "",
  accountName: "",
  accountNumber: "",
  ifsc: "",
  showBank: false,
  showUpiQr: false,
  footer: "",
  paymentTerms: "",
  theme: "red",
};
export async function getSettings(c: Client = db): Promise<Settings> {
  const s = await c.businessSetting.findUnique({ where: { id: "main" } });
  if (!s) return DEFAULT_SETTINGS;
  return {
    businessName: s.businessName,
    tagline: s.tagline,
    address: s.address,
    phone: s.phone,
    upiId: s.upiId,
    upiName: s.upiName,
    bankName: s.bankName,
    accountName: s.accountName,
    accountNumber: s.accountNumber,
    ifsc: s.ifsc,
    showBank: s.showBank,
    showUpiQr: s.showUpiQr,
    footer: s.footer,
    paymentTerms: s.paymentTerms,
    theme: s.theme,
  };
}
/** What a shop needs to pay by UPI, or null when not set up / turned off. */
export const upiPayee = (s: Settings) =>
  s.upiId && s.showUpiQr
    ? { upiId: s.upiId, name: s.upiName || s.businessName }
    : null;

// ---------- Payroll ----------
export type StaffRow = {
  id: string;
  name: string;
  role: string;
  mobile: string;
  monthlySalary: string;
  absentCut: string;
  joinedOn: string;
  userId: string | null;
  login: string | null;
  active: boolean;
  absentToday: boolean;
};
export async function listStaff(
  day: string,
  opts: { id?: string } = {},
  c: Client = db,
): Promise<StaffRow[]> {
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT s.id,s.name,s.role,s.mobile,s."monthlySalary",s."absentCut",s."joinedOn",s."userId",u.name AS login,s.active,
      EXISTS(SELECT 1 FROM "StaffAbsence" a WHERE a."staffId"=s.id AND a.date=${day} AND a."cancelledAt" IS NULL) AS "absentToday"
    FROM "Staff" s LEFT JOIN "User" u ON u.id=s."userId"
    WHERE (${opts.id ?? null}::text IS NULL OR s.id=${opts.id ?? null})
    ORDER BY s.active DESC, s.name`;
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    role: String(r.role),
    mobile: String(r.mobile ?? ""),
    monthlySalary: D(r.monthlySalary as Prisma.Decimal).toFixed(2),
    absentCut: D(r.absentCut as Prisma.Decimal).toFixed(2),
    joinedOn: String(r.joinedOn),
    userId: (r.userId as string | null) ?? null,
    login: (r.login as string | null) ?? null,
    active: Boolean(r.active),
    absentToday: Boolean(r.absentToday),
  }));
}

export type SalaryMonth = {
  staffId: string;
  month: string;
  salary: string;
  absentDays: number;
  absentCut: string;
  advances: string;
  deductions: string;
  bonus: string;
  paid: string;
  balance: string;
};
/**
 * Month sheet: salary − absent days × the person's fixed cut per day + bonus
 * − advances − deductions − paid.
 */
export async function salaryMonths(
  month: string,
  opts: { staffId?: string } = {},
  c: Client = db,
): Promise<SalaryMonth[]> {
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT s.id,s."monthlySalary",s."absentCut",s.active,s."joinedOn",
      (SELECT count(*)::int FROM "StaffAbsence" a WHERE a."staffId"=s.id AND a."cancelledAt" IS NULL AND substr(a.date,1,7)=${month}) AS absent,
      (SELECT COALESCE(sum(amount),0) FROM "SalaryEntry" e WHERE e."staffId"=s.id AND e.month=${month} AND e."cancelledAt" IS NULL AND e.kind='ADVANCE') AS adv,
      (SELECT COALESCE(sum(amount),0) FROM "SalaryEntry" e WHERE e."staffId"=s.id AND e.month=${month} AND e."cancelledAt" IS NULL AND e.kind='DEDUCTION') AS ded,
      (SELECT COALESCE(sum(amount),0) FROM "SalaryEntry" e WHERE e."staffId"=s.id AND e.month=${month} AND e."cancelledAt" IS NULL AND e.kind='BONUS') AS bonus,
      (SELECT COALESCE(sum(amount),0) FROM "SalaryEntry" e WHERE e."staffId"=s.id AND e.month=${month} AND e."cancelledAt" IS NULL AND e.kind='PAYMENT') AS paid
    FROM "Staff" s
    WHERE (${opts.staffId ?? null}::text IS NULL OR s.id=${opts.staffId ?? null})`;
  return rows.map((r) => {
    const salary = D(r.monthlySalary as Prisma.Decimal);
    const absent = Number(r.absent);
    const cut = D(r.absentCut as Prisma.Decimal).times(absent);
    const parts = salaryBalance({
      salary,
      absentDays: absent,
      absentCut: r.absentCut as Prisma.Decimal,
      bonus: r.bonus as Prisma.Decimal,
      advances: r.adv as Prisma.Decimal,
      deductions: r.ded as Prisma.Decimal,
      paid: r.paid as Prisma.Decimal,
    });
    return {
      staffId: String(r.id),
      month,
      salary: salary.toFixed(2),
      absentDays: absent,
      absentCut: cut.toFixed(2),
      advances: D(r.adv as Prisma.Decimal).toFixed(2),
      deductions: D(r.ded as Prisma.Decimal).toFixed(2),
      bonus: D(r.bonus as Prisma.Decimal).toFixed(2),
      paid: D(r.paid as Prisma.Decimal).toFixed(2),
      balance: parts.toFixed(2),
    };
  });
}

export type SalaryEntryRow = {
  id: string;
  kind: string;
  amount: string;
  date: string;
  month: string;
  note: string;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listSalaryEntries(
  staffId: string,
  month: string,
  c: Client = db,
): Promise<SalaryEntryRow[]> {
  const rows = await c.salaryEntry.findMany({
    where: { staffId, month },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  return rows.map((e) => ({
    id: e.id,
    kind: e.kind,
    amount: D(e.amount).toFixed(2),
    date: e.date,
    month: e.month,
    note: e.note,
    cancelledAt: e.cancelledAt?.toISOString() ?? null,
    cancelReason: e.cancelReason,
    createdAt: e.createdAt.toISOString(),
  }));
}
export async function absentDays(
  staffId: string,
  month: string,
  c: Client = db,
): Promise<string[]> {
  const rows = await c.$queryRaw<{ date: string }[]>`
    SELECT date FROM "StaffAbsence" WHERE "staffId"=${staffId} AND "cancelledAt" IS NULL AND substr(date,1,7)=${month} ORDER BY date`;
  return rows.map((r) => r.date);
}
/** Logins that can be linked to a staff member (drivers without one). */
export async function linkableLogins(c: Client = db) {
  return c.$queryRaw<{ id: string; name: string }[]>`
    SELECT u.id,u.name FROM "User" u WHERE u.active AND u.role='DRIVER'
      AND NOT EXISTS(SELECT 1 FROM "Staff" s WHERE s."userId"=u.id) ORDER BY u.name`;
}

// ---------- Purchases, profit and shrinkage ----------
export type PurchaseRow = {
  id: string;
  number: string;
  date: string;
  supplier: string;
  kg: string;
  birds: number | null;
  rate: string;
  amount: string;
  cash: string;
  upi: string;
  paid: string;
  due: string;
  note: string;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listPurchases(
  f: { from?: string; to?: string; limit?: number } = {},
  c: Client = db,
): Promise<PurchaseRow[]> {
  const rows = await c.bookPurchase.findMany({
    where: {
      date: {
        ...(f.from ? { gte: f.from } : {}),
        ...(f.to ? { lte: f.to } : {}),
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: Math.min(f.limit ?? 200, 1000),
  });
  return rows.map((p) => ({
    id: p.id,
    number: p.number,
    date: p.date,
    supplier: p.supplier,
    kg: D(p.kg).toString(),
    birds: p.birds,
    rate: D(p.rate).toFixed(2),
    amount: D(p.amount).toFixed(2),
    cash: D(p.cash).toFixed(2),
    upi: D(p.upi).toFixed(2),
    paid: D(p.cash).plus(p.upi).toFixed(2),
    due: D(p.amount).minus(p.cash).minus(p.upi).toFixed(2),
    note: p.note,
    cancelledAt: p.cancelledAt?.toISOString() ?? null,
    cancelReason: p.cancelReason,
    createdAt: p.createdAt.toISOString(),
  }));
}
export async function supplierNames(c: Client = db) {
  const rows = await c.$queryRaw<{ supplier: string }[]>`
    SELECT supplier FROM "BookPurchase" WHERE "cancelledAt" IS NULL
    GROUP BY supplier ORDER BY max("createdAt") DESC LIMIT 50`;
  return rows.map((r) => r.supplier);
}

export type DayStock = {
  date: string;
  boughtKg: string;
  soldKg: string;
  bought: string;
  sales: string;
  shrinkage: string | null;
};
/** Per day kg bought and sold with shrinkage, for a date range. */
export async function stockByDay(
  from: string,
  to: string,
  c: Client = db,
): Promise<DayStock[]> {
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    WITH days AS (
      SELECT date, kg AS bkg, amount AS bamt, 0::numeric AS skg, 0::numeric AS samt FROM "BookPurchase" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}
      UNION ALL
      SELECT date, 0, 0, kg, amount FROM "DeliveryReceipt" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}
    )
    SELECT date, sum(bkg) AS bkg, sum(bamt) AS bamt, sum(skg) AS skg, sum(samt) AS samt
    FROM days GROUP BY date ORDER BY date DESC`;
  return rows.map((r) => {
    const s = shrinkage(r.skg as Prisma.Decimal, r.bkg as Prisma.Decimal);
    return {
      date: String(r.date),
      boughtKg: D(r.bkg as Prisma.Decimal).toString(),
      soldKg: D(r.skg as Prisma.Decimal).toString(),
      bought: D(r.bamt as Prisma.Decimal).toFixed(2),
      sales: D(r.samt as Prisma.Decimal).toFixed(2),
      shrinkage: s ? s.toFixed(2) : null,
    };
  });
}

export type Profit = {
  month: string;
  from: string;
  to: string;
  sales: string;
  purchases: string;
  driverExpenses: string;
  shopExpenses: string;
  salaries: string;
  profit: string;
  soldKg: string;
  boughtKg: string;
  shrinkage: string | null;
  days: DayStock[];
};
/**
 * Profit for one month (up to today for the current month):
 * sales − chicken bought − driver expenses − shop & other expenses − salary cost. Salary cost is each
 * working person's monthly salary (for the current month, only the days so
 * far) less absent-day cuts and amounts cut, plus bonuses: what the work
 * costs, whether paid yet or not.
 */
export async function profitForMonth(
  month: string,
  today: string,
  c: Client = db,
): Promise<Profit> {
  const from = month + "-01";
  const end = new Date(from + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  const last = end.toISOString().slice(0, 10);
  const to = last < today ? last : today;
  const [[t], sheets, days] = await Promise.all([
    c.$queryRaw<Record<string, Prisma.Decimal>[]>`
      SELECT
        (SELECT COALESCE(sum(amount),0) FROM "DeliveryReceipt" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS sales,
        (SELECT COALESCE(sum(kg),0) FROM "DeliveryReceipt" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS sold,
        (SELECT COALESCE(sum(amount),0) FROM "BookPurchase" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS bought,
        (SELECT COALESCE(sum(kg),0) FROM "BookPurchase" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS boughtkg,
        (SELECT COALESCE(sum(amount),0) FROM "DriverExpense" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS expenses,
        (SELECT COALESCE(sum(amount),0) FROM "BusinessExpense" WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}) AS shop`,
    salaryCost(
      month,
      last,
      // Current month: salary up to today only, so profit so far is fair.
      to < last ? Number(to.slice(8)) / Number(last.slice(8)) : 1,
      c,
    ),
    stockByDay(from, to, c),
  ]);
  const profit = D(t.sales)
    .minus(t.bought)
    .minus(t.expenses)
    .minus(t.shop)
    .minus(sheets);
  const s = shrinkage(t.sold, t.boughtkg);
  return {
    month,
    from,
    to,
    sales: D(t.sales).toFixed(2),
    purchases: D(t.bought).toFixed(2),
    driverExpenses: D(t.expenses).toFixed(2),
    shopExpenses: D(t.shop).toFixed(2),
    salaries: sheets.toFixed(2),
    profit: profit.toFixed(2),
    soldKg: D(t.sold).toString(),
    boughtKg: D(t.boughtkg).toString(),
    shrinkage: s ? s.toFixed(2) : null,
    days,
  };
}
async function salaryCost(
  month: string,
  lastDay: string,
  share: number,
  c: Client,
) {
  const rows = await c.$queryRaw<Record<string, unknown>[]>`
    SELECT s.id,s."joinedOn",s.active,
      EXISTS(SELECT 1 FROM "SalaryEntry" e WHERE e."staffId"=s.id AND e.month=${month} AND e."cancelledAt" IS NULL) AS has
    FROM "Staff" s`;
  const ids = rows
    .filter((r) => String(r.joinedOn) <= lastDay && (r.active || r.has))
    .map((r) => String(r.id));
  const sheets = await salaryMonths(month, {}, c);
  return sheets
    .filter((m) => ids.includes(m.staffId))
    .reduce(
      (t, m) =>
        t
          .plus(D(m.salary).times(share).toDecimalPlaces(2))
          .minus(m.absentCut)
          .minus(m.deductions)
          .plus(m.bonus),
      D(0),
    );
}

// ---------- Shop & other business expenses ----------
export type BusinessExpenseRow = {
  id: string;
  date: string;
  category: string;
  amount: string;
  paidVia: string;
  vehicle: string;
  note: string;
  hasPhoto: boolean;
  cancelledAt: string | null;
  cancelReason: string;
  createdAt: string;
};
export async function listBusinessExpenses(
  f: { from?: string; to?: string; limit?: number } = {},
  c: Client = db,
): Promise<BusinessExpenseRow[]> {
  const rows = await c.businessExpense.findMany({
    where: {
      date: {
        ...(f.from ? { gte: f.from } : {}),
        ...(f.to ? { lte: f.to } : {}),
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: Math.min(f.limit ?? 300, 2000),
    omit: { photo: true },
  });
  const photos = new Set(
    (
      await c.businessExpense.findMany({
        where: { id: { in: rows.map((r) => r.id) }, photo: { not: null } },
        select: { id: true },
      })
    ).map((r) => r.id),
  );
  return rows.map((e) => ({
    id: e.id,
    date: e.date,
    category: e.category,
    amount: D(e.amount).toFixed(2),
    paidVia: e.paidVia,
    vehicle: e.vehicle,
    note: e.note,
    hasPhoto: photos.has(e.id),
    cancelledAt: e.cancelledAt?.toISOString() ?? null,
    cancelReason: e.cancelReason,
    createdAt: e.createdAt.toISOString(),
  }));
}
/** Categories used before, most used first (for quick choices). */
export async function usedExpenseCategories(c: Client = db) {
  const rows = await c.$queryRaw<{ category: string }[]>`
    SELECT category FROM "BusinessExpense" WHERE "cancelledAt" IS NULL
    GROUP BY category ORDER BY count(*) DESC LIMIT 40`;
  return rows.map((r) => r.category);
}

/** Absences between two dates (inclusive), as "staffId|date" keys. */
export async function absencesBetween(
  from: string,
  to: string,
  opts: { staffId?: string } = {},
  c: Client = db,
) {
  const rows = await c.$queryRaw<{ staffId: string; date: string }[]>`
    SELECT "staffId",date FROM "StaffAbsence"
    WHERE "cancelledAt" IS NULL AND date BETWEEN ${from} AND ${to}
      AND (${opts.staffId ?? null}::text IS NULL OR "staffId"=${opts.staffId ?? null})`;
  return new Set(rows.map((r) => r.staffId + "|" + r.date));
}

// ---------- Traders and weekly bills ----------
export type Trader = {
  id: string;
  name: string;
  mobile: string;
  whatsapp: string | null;
  weeklyBill: boolean;
  active: boolean;
  shops: number;
  due: string;
  /** Old due on his own account (from before the app). */
  openingDue: string;
};
export async function listTraders(
  opts: { id?: string } = {},
  c: Client = db,
): Promise<Trader[]> {
  const rows = await c.$queryRaw<
    (Omit<Trader, "due" | "openingDue"> & { due: Prisma.Decimal; openingDue: Prisma.Decimal })[]
  >`
    SELECT t.id,t.name,t.mobile,t.whatsapp,t."weeklyBill",t.active,
      (SELECT count(*)::int FROM "Customer" c WHERE c."traderId"=t.id AND NOT c."traderAccount") AS shops,
      COALESCE((SELECT a."openingDue" FROM "Customer" a WHERE a."traderId"=t.id AND a."traderAccount"),0) AS "openingDue",
      COALESCE((SELECT sum(c."openingDue") FROM "Customer" c WHERE c."traderId"=t.id),0)
        + COALESCE((SELECT sum(r.amount-r.cash-r.upi) FROM "DeliveryReceipt" r JOIN "Customer" c ON c.id=r."customerId" WHERE c."traderId"=t.id AND r."cancelledAt" IS NULL),0)
        - COALESCE((SELECT sum(p.cash+p.upi) FROM "DuePayment" p JOIN "Customer" c ON c.id=p."customerId" WHERE c."traderId"=t.id AND p."cancelledAt" IS NULL),0) AS due
    FROM "Trader" t
    WHERE (${opts.id ?? null}::text IS NULL OR t.id=${opts.id ?? null})
    ORDER BY t.active DESC, t.name`;
  return rows.map((r) => ({
    ...r,
    due: D(r.due).toFixed(2),
    openingDue: D(r.openingDue).toFixed(2),
  }));
}

/** Monday..Sunday of the week holding `day` (YYYY-MM-DD), moved by `shift` weeks. */
export function weekOf(day: string, shift = 0) {
  const d = new Date(day + "T00:00:00Z");
  const back = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - back + shift * 7);
  const from = d.toISOString().slice(0, 10);
  d.setUTCDate(d.getUTCDate() + 6);
  return { from, to: d.toISOString().slice(0, 10) };
}

export type PartyBill = {
  from: string;
  to: string;
  previous: string;
  lines: {
    id: string;
    number: string;
    date: string;
    shop: string;
    birds: number | null;
    kg: string;
    rate: string;
    amount: string;
  }[];
  payments: { date: string; label: string; amount: string }[];
  charged: string;
  received: string;
  total: string;
};
/**
 * One bill for one shop or all of a trader's shops over a date range:
 * balance before the range, every receipt in it, every payment in it
 * (on the receipt and later), and the balance at the end.
 */
export async function partyBill(
  customerIds: string[],
  from: string,
  to: string,
  c: Client = db,
): Promise<PartyBill> {
  const ids = customerIds.length ? customerIds : ["-"];
  const [prev] = await c.$queryRaw<{ v: Prisma.Decimal }[]>`
    SELECT COALESCE((SELECT sum("openingDue") FROM "Customer" WHERE id = ANY(${ids}::text[])),0)
      + COALESCE((SELECT sum(amount-cash-upi) FROM "DeliveryReceipt" WHERE "customerId" = ANY(${ids}::text[]) AND "cancelledAt" IS NULL AND date < ${from}),0)
      - COALESCE((SELECT sum(cash+upi) FROM "DuePayment" WHERE "customerId" = ANY(${ids}::text[]) AND "cancelledAt" IS NULL AND date < ${from}),0) AS v`;
  const receipts = await c.$queryRaw<
    {
      id: string;
      number: string;
      date: string;
      shop: string;
      birds: number | null;
      kg: Prisma.Decimal;
      rate: Prisma.Decimal;
      amount: Prisma.Decimal;
      cash: Prisma.Decimal;
      upi: Prisma.Decimal;
    }[]
  >`
    SELECT r.id,r.number,r.date,COALESCE(NULLIF(r."deliveredAt",''),c.name) AS shop,r.birds,r.kg,r.rate,r.amount,r.cash,r.upi
    FROM "DeliveryReceipt" r JOIN "Customer" c ON c.id=r."customerId"
    WHERE r."customerId" = ANY(${ids}::text[]) AND r."cancelledAt" IS NULL
      AND r.date BETWEEN ${from} AND ${to}
    ORDER BY r.date, c.name, r.number`;
  const later = await c.$queryRaw<
    { date: string; cash: Prisma.Decimal; upi: Prisma.Decimal }[]
  >`
    SELECT date,cash,upi FROM "DuePayment"
    WHERE "customerId" = ANY(${ids}::text[]) AND "cancelledAt" IS NULL
      AND date BETWEEN ${from} AND ${to}`;
  // Payments on the bill: one line per day and method.
  const byDay = new Map<string, Prisma.Decimal>();
  const add = (date: string, label: string, v: Prisma.Decimal) => {
    if (!D(v).gt(0)) return;
    const k = date + "|" + label;
    byDay.set(k, (byDay.get(k) ?? D(0)).plus(v));
  };
  for (const r of receipts) {
    add(r.date, "CASH", r.cash);
    add(r.date, "UPI", r.upi);
  }
  for (const p of later) {
    add(p.date, "CASH", p.cash);
    add(p.date, "UPI", p.upi);
  }
  const payments = [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => {
      const [date, label] = k.split("|");
      return { date, label, amount: v.toFixed(2) };
    });
  const charged = receipts.reduce((a, r) => a.plus(r.amount), D(0));
  const received = payments.reduce((a, p) => a.plus(p.amount), D(0));
  const previous = D(prev?.v);
  return {
    from,
    to,
    previous: previous.toFixed(2),
    lines: receipts.map((r) => ({
      id: r.id,
      number: r.number,
      date: r.date,
      shop: r.shop,
      birds: r.birds,
      kg: D(r.kg).toFixed(3),
      rate: D(r.rate).toFixed(2),
      amount: D(r.amount).toFixed(2),
    })),
    payments,
    charged: charged.toFixed(2),
    received: received.toFixed(2),
    total: previous.plus(charged).minus(received).toFixed(2),
  };
}

/**
 * Parties for the weekly statement: traders (their shops and own account
 * together) and shops not under a trader. Weekly payers only, or with `all`
 * every active party that took chicken, paid, or owes.
 */
export async function weeklyParties(
  from: string,
  to: string,
  c: Client = db,
  opts: { all?: boolean } = {},
) {
  const [traders, shops, accounts] = await Promise.all([
    listTraders({}, c),
    listShops({}, c),
    c.customer.findMany({
      where: { traderAccount: true },
      select: { id: true, traderId: true },
    }),
  ]);
  const out: {
    kind: "trader" | "shop";
    id: string;
    name: string;
    shops: number;
    weekly: boolean;
    week: string;
    paid: string;
    due: string;
  }[] = [];
  const take = (b: PartyBill, weekly: boolean) =>
    opts.all
      ? Number(b.charged) > 0 || Number(b.received) > 0 || Number(b.total) !== 0
      : weekly;
  for (const t of traders.filter((t) => t.active && (opts.all || t.weeklyBill))) {
    const ids = [
      ...shops.filter((s) => s.traderId === t.id).map((s) => s.id),
      ...accounts.filter((a) => a.traderId === t.id).map((a) => a.id),
    ];
    const b = await partyBill(ids, from, to, c);
    if (take(b, t.weeklyBill))
      out.push({
        kind: "trader", id: t.id, name: t.name, shops: t.shops, weekly: t.weeklyBill,
        week: b.charged, paid: b.received, due: b.total,
      });
  }
  // Shops under a trader listed here are on his statement.
  const underTrader = new Set(
    traders.filter((t) => t.active && (opts.all || t.weeklyBill)).map((t) => t.id),
  );
  for (const s of shops.filter(
    (s) =>
      s.active &&
      (opts.all || s.weeklyBill) &&
      !(s.traderId && underTrader.has(s.traderId)),
  )) {
    const b = await partyBill([s.id], from, to, c);
    if (take(b, s.weeklyBill))
      out.push({
        kind: "shop", id: s.id, name: s.name, shops: 1, weekly: s.weeklyBill,
        week: b.charged, paid: b.received, due: b.total,
      });
  }
  return out;
}

/** The trader's own account (where his trader receipts go), if made yet. */
export async function traderAccountId(traderId: string, c: Client = db) {
  const a = await c.customer.findFirst({
    where: { traderId, traderAccount: true },
    select: { id: true },
  });
  return a?.id ?? null;
}

export type TraderReceiptRow = {
  batch: string;
  date: string;
  lines: number;
  kg: string;
  amount: string;
  received: string;
};
/** A trader's receipts, newest first (deleted ones left out). */
export async function listTraderReceipts(
  traderId: string,
  c: Client = db,
): Promise<TraderReceiptRow[]> {
  const rows = await c.$queryRaw<
    { batch: string; date: string; lines: number; kg: Prisma.Decimal; amount: Prisma.Decimal; received: Prisma.Decimal }[]
  >`
    SELECT r.batch,min(r.date) AS date,count(*)::int AS lines,sum(r.kg) AS kg,sum(r.amount) AS amount,
      COALESCE((SELECT sum(p.cash+p.upi) FROM "DuePayment" p WHERE p.batch=r.batch AND p."cancelledAt" IS NULL),0) AS received
    FROM "DeliveryReceipt" r JOIN "Customer" cu ON cu.id=r."customerId"
    WHERE cu."traderId"=${traderId} AND cu."traderAccount" AND r.batch IS NOT NULL AND r."cancelledAt" IS NULL
    GROUP BY r.batch
    ORDER BY (SELECT min(b."createdAt") FROM "DeliveryReceipt" b WHERE b.batch=r.batch) DESC
    LIMIT 200`;
  return rows.map((r) => ({
    batch: r.batch,
    date: r.date,
    lines: r.lines,
    kg: D(r.kg).toFixed(3),
    amount: D(r.amount).toFixed(2),
    received: D(r.received).toFixed(2),
  }));
}

export type TraderReceipt = {
  batch: string;
  traderId: string;
  date: string;
  deleted: { at: Date; reason: string } | null;
  lines: {
    id: string;
    number: string;
    deliveredAt: string;
    birds: number | null;
    kg: string;
    rate: string;
    amount: string;
  }[];
  total: string;
  previous: string;
  payments: { id: string; number: string; date: string; label: string; amount: string }[];
  received: string;
  balance: string;
};
/**
 * One trader receipt: its lines, the trader's balance before it (everything
 * on his account saved earlier), the money received with it, and the balance.
 */
export async function traderReceipt(
  batch: string,
  c: Client = db,
): Promise<TraderReceipt | null> {
  const lines = await c.$queryRaw<
    {
      id: string; number: string; deliveredAt: string; birds: number | null; kg: Prisma.Decimal; rate: Prisma.Decimal;
      amount: Prisma.Decimal; date: string; customerId: string; traderId: string; createdAt: Date;
      cancelledAt: Date | null; cancelReason: string;
    }[]
  >`
    SELECT r.id,r.number,r."deliveredAt",r.birds,r.kg,r.rate,r.amount,r.date,r."customerId",cu."traderId",
      r."createdAt",r."cancelledAt",r."cancelReason"
    FROM "DeliveryReceipt" r JOIN "Customer" cu ON cu.id=r."customerId"
    WHERE r.batch=${batch}
    ORDER BY r."createdAt",r.number`;
  if (!lines.length) return null;
  const live = lines.filter((l) => !l.cancelledAt);
  const shown = live.length ? live : lines;
  const first = lines[0];
  const since = first.createdAt;
  const [prev] = await c.$queryRaw<{ v: Prisma.Decimal }[]>`
    SELECT (SELECT "openingDue" FROM "Customer" WHERE id=${first.customerId})
      + COALESCE((SELECT sum(r.amount-r.cash-r.upi) FROM "DeliveryReceipt" r WHERE r."customerId"=${first.customerId} AND r."cancelledAt" IS NULL
          AND r.batch IS DISTINCT FROM ${batch}
          AND COALESCE((SELECT min(b."createdAt") FROM "DeliveryReceipt" b WHERE b.batch=r.batch), r."createdAt") < ${since}),0)
      - COALESCE((SELECT sum(p.cash+p.upi) FROM "DuePayment" p WHERE p."customerId"=${first.customerId} AND p."cancelledAt" IS NULL
          AND p.batch IS DISTINCT FROM ${batch}
          AND COALESCE((SELECT min(b."createdAt") FROM "DeliveryReceipt" b WHERE b.batch=p.batch), p."createdAt") < ${since}),0) AS v`;
  const pays = await c.$queryRaw<
    { id: string; number: string; date: string; cash: Prisma.Decimal; upi: Prisma.Decimal; cancelledAt: Date | null }[]
  >`
    SELECT id,number,date,cash,upi,"cancelledAt" FROM "DuePayment" WHERE batch=${batch} ORDER BY number`;
  const payments = pays
    .filter((p) => (live.length ? !p.cancelledAt : true))
    .flatMap((p) => [
      ...(D(p.cash).gt(0) ? [{ id: p.id, number: p.number, date: p.date, label: "CASH", amount: D(p.cash).toFixed(2) }] : []),
      ...(D(p.upi).gt(0) ? [{ id: p.id, number: p.number, date: p.date, label: "UPI", amount: D(p.upi).toFixed(2) }] : []),
    ]);
  const total = shown.reduce((a, l) => a.plus(l.amount), D(0));
  const received = payments.reduce((a, p) => a.plus(p.amount), D(0));
  const previous = D(prev?.v);
  return {
    batch,
    traderId: first.traderId,
    date: first.date,
    deleted: live.length ? null : { at: first.cancelledAt!, reason: first.cancelReason },
    lines: shown.map((l) => ({
      id: l.id,
      number: l.number,
      deliveredAt: l.deliveredAt,
      birds: l.birds,
      kg: D(l.kg).toFixed(3),
      rate: D(l.rate).toFixed(2),
      amount: D(l.amount).toFixed(2),
    })),
    total: total.toFixed(2),
    previous: previous.toFixed(2),
    payments,
    received: received.toFixed(2),
    balance: previous.plus(total).minus(received).toFixed(2),
  };
}

export type TraderPayment = {
  id: string;
  number: string;
  date: string;
  customerId: string;
  collectorId: string;
  cash: string;
  upi: string;
  upiRef: string;
  note: string;
  /** Set when it was received with a trader receipt (edit it there). */
  batch: string | null;
};
/** Money received from a trader (his account and his shops), newest first. */
export async function listTraderPayments(
  traderId: string,
  c: Client = db,
): Promise<TraderPayment[]> {
  const rows = await c.duePayment.findMany({
    where: {
      cancelledAt: null,
      customerId: {
        in: (
          await c.customer.findMany({ where: { traderId }, select: { id: true } })
        ).map((x) => x.id),
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
  return rows.map((p) => ({
    id: p.id,
    number: p.number,
    date: p.date,
    customerId: p.customerId,
    collectorId: p.collectorId,
    cash: D(p.cash).toFixed(2),
    upi: D(p.upi).toFixed(2),
    upiRef: p.upiRef,
    note: p.note,
    batch: p.batch,
  }));
}
