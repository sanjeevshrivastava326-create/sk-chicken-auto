import { createHash, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { check } from "../trading/validation";
import { businessDate } from "../trading/math";
import {
  enqueueNotification,
  normalizePhone,
} from "../integrations/whatsapp/service";
import { bookCommand, type BookCommand } from "./validation";
import { NO_LOGIN_DOMAIN } from "./labels";
import { receiptAmount, receiptDue, type Num } from "./math";
import { driverCashInHand, isAdmin, shopDue } from "./queries";

type Tx = Prisma.TransactionClient;
type Actor = { id: string; role: string; name: string };
const D = (v: Num) => new Prisma.Decimal(v);

// Next number in a series (R00001, P00001), serialised by an advisory lock so
// two drivers saving at the same moment never get the same number.
async function nextNumber(tx: Tx, prefix: "R" | "P" | "B" | "T") {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-number:" + prefix}))`;
  // T: trader receipts, numbered by the batch their lines share.
  const sql =
    prefix === "T"
      ? `SELECT max(substr(batch,2)::int) AS n FROM "DeliveryReceipt" WHERE batch IS NOT NULL`
      : `SELECT max(substr(number,2)::int) AS n FROM "${
          { R: "DeliveryReceipt", P: "DuePayment", B: "BookPurchase" }[prefix]
        }"`;
  const [r] = await tx.$queryRawUnsafe<{ n: number | null }[]>(sql);
  return prefix + String((r?.n ?? 0) + 1).padStart(5, "0");
}
async function nextShopCode(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('book-shop-code'))`;
  const [r] = await tx.$queryRaw<{ n: number | null }[]>`
    SELECT max(substr(code,2)::int) AS n FROM "Customer" WHERE code ~ '^S[0-9]+$'`;
  return "S" + String((r?.n ?? 0) + 1).padStart(4, "0");
}
async function setConsent(
  tx: Tx,
  actor: Actor,
  customerId: string,
  phone: string,
  on: boolean,
) {
  const [current] = await tx.$queryRaw<{ status: string; phone: string }[]>`
    SELECT status,phone FROM "CurrentMessagingConsent" WHERE "customerId"=${customerId}`;
  const status = on ? "OPTED_IN" : "OPTED_OUT";
  const p = normalizePhone(phone);
  if (!current && !on) return;
  if (current?.status === status && current.phone === p) return;
  await tx.messagingConsent.create({
    data: {
      id: randomUUID(),
      customerId,
      status,
      phone: p,
      source: "STAFF",
      actorId: actor.id,
      evidence: on
        ? "Shop agreed to WhatsApp receipts (recorded by " + actor.name + ")"
        : "WhatsApp receipts turned off by " + actor.name,
    },
  });
}
const findTrader = async (tx: Tx, id: string) => {
  const t = await tx.trader.findUnique({ where: { id } });
  check(t, "Trader not found", 404);
  return t;
};
// A trader's own account: where his trader receipts, old due and payments
// go. Made once, hidden from the shop list.
async function traderAccount(
  tx: Tx,
  trader: { id: string; name: string; mobile: string; whatsapp: string | null },
) {
  return (
    (await tx.customer.findFirst({
      where: { traderId: trader.id, traderAccount: true },
    })) ??
    (await tx.customer.create({
      data: {
        id: randomUUID(),
        code: "TA-" + trader.id.slice(0, 12),
        traderId: trader.id,
        traderAccount: true,
        name: trader.name,
        contact: trader.name,
        mobile: trader.mobile,
        whatsapp: trader.whatsapp,
        billingAddress: "",
      },
    }))
  );
}
const findDriver = async (tx: Tx, id: string) => {
  const u = await tx.user.findUnique({ where: { id } });
  check(u?.active, "Driver not found or inactive", 422);
  return u;
};

// The owner may enter records for a driver and for an earlier day (from the
// paper book): up to 60 days back, never in the future. Drivers enter only
// their own records for today.
async function entryFor(
  tx: Tx,
  actor: Actor,
  admin: boolean,
  personId: string | undefined,
  date: string | undefined,
) {
  const today = businessDate();
  const who = personId ?? actor.id;
  if (who !== actor.id) {
    check(admin, "Only the owner can enter records for someone else", 403);
    await findDriver(tx, who);
  }
  const day = date ?? today;
  if (day !== today) {
    check(admin, "Only the owner can enter an earlier date", 403);
    check(day < today, "The date cannot be in the future", 422);
    const earliest = new Date(today + "T00:00:00Z");
    earliest.setUTCDate(earliest.getUTCDate() - 60);
    check(
      day >= earliest.toISOString().slice(0, 10),
      "Only the last 60 days can be entered",
      422,
    );
  }
  return { who, day };
}

/**
 * A driver the owner enters records for. No password and an email address
 * that can never receive mail, so this person cannot sign in.
 */
async function addDriverWithoutLogin(tx: Tx, name: string) {
  const id = randomUUID();
  await tx.user.create({
    data: {
      id,
      name,
      email: `driver-${id}@${NO_LOGIN_DOMAIN}`,
      role: "DRIVER",
      emailVerified: false,
    },
  });
  return id;
}

// Editing an entry = saving a corrected copy and keeping the old one as
// "Edited" (like Delete), so totals stay right and the history shows the change.
const EDITABLE = {
  createReceipt: "deliveryReceipt",
  collectDue: "duePayment",
  addExpense: "driverExpense",
  handover: "driverCash",
  giveAdvance: "driverCash",
  addSalaryEntry: "salaryEntry",
  createPurchase: "bookPurchase",
  addBusinessExpense: "businessExpense",
} as const;
type Editable = {
  findUnique(a: { where: { requestId: string } }): Promise<unknown>;
  updateMany(a: {
    where: { id: string; cancelledAt?: null };
    data: { cancelledAt?: Date; cancelledBy?: string; cancelReason: string };
  }): Promise<{ count: number }>;
};
async function startEdit(tx: Tx, actor: Actor, c: BookCommand) {
  if (!(c.type in EDITABLE) || !("replaces" in c) || !c.replaces) return null;
  check(isAdmin(actor.role), "Only the owner can edit entries", 403);
  const table = tx[EDITABLE[c.type as keyof typeof EDITABLE]] as unknown as Editable;
  const id = c.replaces;
  // The same save sent twice: the first one already replaced it.
  if (await table.findUnique({ where: { requestId: (c as { requestId: string }).requestId } }))
    return null;
  const r = await table.updateMany({
    where: { id, cancelledAt: null },
    data: { cancelledAt: new Date(), cancelledBy: actor.id, cancelReason: "Edited" },
  });
  check(r.count === 1, "This entry was already edited or deleted. Refresh the page.", 409);
  return async (result: { number?: string }) => {
    if (result?.number)
      await table.updateMany({
        where: { id },
        data: { cancelReason: `Edited: now ${result.number}` },
      });
  };
}

export async function executeBook(actorId: string, input: unknown) {
  const c = bookCommand.parse(input);
  return db.$transaction(
    async (tx) => {
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      const edit = await startEdit(tx, actor, c);
      const result = await run(tx, actor, c);
      await edit?.(result as { number?: string });
      await tx.auditLog.create({
        data: {
          actorId,
          action: "book." + c.type,
          entityType: "DeliveryBook",
          entityId: String((result as { id?: string }).id ?? "-"),
          requestId: randomUUID(),
        },
      });
      return result;
    },
    {
      maxWait: 20000,
      timeout: 30000,
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    },
  );
}

async function run(tx: Tx, actor: Actor, c: BookCommand) {
  const admin = isAdmin(actor.role);
  const ownerOnly = () => check(admin, "Only the owner can do this", 403);
  switch (c.type) {
    case "createShop": {
      check(
        admin || D(c.openingDue).isZero(),
        "Only the owner can set old dues",
        403,
      );
      if (c.traderId) {
        ownerOnly();
        await findTrader(tx, c.traderId);
      }
      const id = randomUUID();
      const shop = await tx.customer.create({
        data: {
          id,
          traderId: c.traderId ?? null,
          weeklyBill: c.weeklyBill ?? false,
          code: await nextShopCode(tx),
          name: c.name,
          contact: c.name,
          mobile: c.mobile,
          whatsapp: c.whatsapp || null,
          billingAddress: c.address,
          openingDue: c.openingDue,
        },
      });
      if (c.rate)
        await tx.shopRate.create({
          data: {
            id: randomUUID(),
            customerId: id,
            rate: c.rate,
            actorId: actor.id,
          },
        });
      if (c.whatsappConsent)
        await setConsent(tx, actor, id, c.whatsapp || c.mobile, true);
      return { id: shop.id, code: shop.code };
    }
    case "updateShop": {
      ownerOnly();
      const old = await tx.customer.findUnique({ where: { id: c.id } });
      check(old, "Shop not found", 404);
      await tx.customer.update({
        where: { id: c.id },
        data: {
          name: c.name,
          contact: c.name,
          mobile: c.mobile,
          whatsapp: c.whatsapp || null,
          billingAddress: c.address,
          openingDue: c.openingDue,
          active: c.active,
          ...(c.traderId !== undefined
            ? {
                traderId: c.traderId
                  ? (await findTrader(tx, c.traderId)).id
                  : null,
              }
            : {}),
          ...(c.weeklyBill !== undefined ? { weeklyBill: c.weeklyBill } : {}),
          version: { increment: 1 },
        },
      });
      await setConsent(
        tx,
        actor,
        c.id,
        c.whatsapp || c.mobile,
        c.whatsappConsent,
      );
      return { id: c.id };
    }
    case "createTrader": {
      ownerOnly();
      const id = randomUUID();
      await tx.trader.create({
        data: {
          id,
          name: c.name,
          mobile: c.mobile,
          whatsapp: c.whatsapp || null,
          weeklyBill: c.weeklyBill,
        },
      });
      if (c.openingDue && D(c.openingDue).gt(0)) {
        const account = await traderAccount(tx, {
          id,
          name: c.name,
          mobile: c.mobile,
          whatsapp: c.whatsapp || null,
        });
        await tx.customer.update({
          where: { id: account.id },
          data: { openingDue: c.openingDue },
        });
      }
      return { id };
    }
    case "updateTrader": {
      ownerOnly();
      await findTrader(tx, c.id);
      await tx.trader.update({
        where: { id: c.id },
        data: {
          name: c.name,
          mobile: c.mobile,
          whatsapp: c.whatsapp || null,
          weeklyBill: c.weeklyBill,
          active: c.active,
        },
      });
      // His own account follows his name and number; old due if given.
      const t = await findTrader(tx, c.id);
      const has = await tx.customer.findFirst({
        where: { traderId: c.id, traderAccount: true },
      });
      if (has || (c.openingDue && D(c.openingDue).gt(0))) {
        const account = has ?? (await traderAccount(tx, t));
        await tx.customer.update({
          where: { id: account.id },
          data: {
            name: t.name,
            contact: t.name,
            mobile: t.mobile,
            whatsapp: t.whatsapp,
            ...(c.openingDue !== undefined ? { openingDue: c.openingDue } : {}),
            version: { increment: 1 },
          },
        });
      }
      return { id: c.id };
    }
    case "setShopTrader": {
      ownerOnly();
      check(
        await tx.customer.findUnique({ where: { id: c.customerId } }),
        "Shop not found",
        404,
      );
      if (c.traderId) await findTrader(tx, c.traderId);
      await tx.customer.update({
        where: { id: c.customerId },
        data: { traderId: c.traderId, version: { increment: 1 } },
      });
      return { id: c.customerId };
    }
    case "collectTrader": {
      // One payment from a trader, shared across his shops: the shop that
      // owes the most is paid first. Each share is a normal due payment.
      ownerOnly();
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-trader:" + c.traderId}))`;
      const trader = await findTrader(tx, c.traderId);
      const shops = await tx.customer.findMany({
        where: { traderId: c.traderId },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const shareId = (shopId: string) => {
        const h = createHash("sha256")
          .update(c.requestId + ":" + shopId)
          .digest("hex");
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
      };
      const repeat = await tx.duePayment.findMany({
        where: { requestId: { in: shops.map((x) => shareId(x.id)) } },
        select: { id: true, number: true },
      });
      if (repeat.length)
        return {
          id: repeat[0].id,
          numbers: repeat.map((r) => r.number),
          repeated: true,
        };
      const entry = await entryFor(tx, actor, admin, undefined, c.date);
      // Money beyond what he owes is kept as advance on his own account.
      const account = await traderAccount(tx, trader);
      if (!shops.some((x) => x.id === account.id)) shops.push({ id: account.id });
      for (const x of shops)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-shop:" + x.id}))`;
      const dues = await Promise.all(
        shops.map(async (x) => ({ id: x.id, due: await shopDue(x.id, tx) })),
      );
      const owed = dues.reduce(
        (a, x) => (x.due.gt(0) ? a.plus(x.due) : a),
        D(0),
      );
      let cash = D(c.cash);
      let upi = D(c.upi);
      const paid = cash.plus(upi);
      check(paid.gt(0), "Enter the cash or UPI amount received", 422);
      // Most owed first; his own account last, taking whatever is left over.
      dues.sort((a, b) =>
        a.id === account.id ? 1 : b.id === account.id ? -1 : b.due.cmp(a.due),
      );
      const numbers: string[] = [];
      let first = "";
      for (const x of dues) {
        const last = x.id === account.id;
        if ((!last && !x.due.gt(0)) || cash.plus(upi).isZero()) continue;
        const cap = last ? cash.plus(upi) : x.due;
        const cashPart = Prisma.Decimal.min(cash, cap);
        const upiPart = Prisma.Decimal.min(upi, cap.minus(cashPart));
        cash = cash.minus(cashPart);
        upi = upi.minus(upiPart);
        const id = randomUUID();
        const number = await nextNumber(tx, "P");
        await tx.duePayment.create({
          data: {
            id,
            number,
            requestId: shareId(x.id),
            customerId: x.id,
            collectorId: entry.who,
            enteredBy: actor.id,
            date: entry.day,
            cash: cashPart,
            upi: upiPart,
            upiRef: upiPart.gt(0) ? c.upiRef : "",
            note: c.note || "Trader payment",
          },
        });
        numbers.push(number);
        first ||= id;
      }
      return { id: first, numbers, due: owed.minus(paid).toFixed(2) };
    }
    case "setRate": {
      ownerOnly();
      check(
        await tx.customer.findUnique({ where: { id: c.customerId } }),
        "Shop not found",
        404,
      );
      return tx.shopRate.create({
        data: {
          id: randomUUID(),
          customerId: c.customerId,
          rate: c.rate,
          actorId: actor.id,
        },
        select: { id: true },
      });
    }
    case "createReceipt": {
      const old = await tx.deliveryReceipt.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) {
        check(
          (old.enteredBy ?? old.driverId) === actor.id,
          "Request belongs to another user",
          409,
        );
        return { id: old.id, number: old.number, repeated: true };
      }
      const { who, day } = await entryFor(tx, actor, admin, c.driverId, c.date);
      check(
        admin || !c.paperSigned,
        "Only the owner can enter paper receipts",
        403,
      );
      // No signature needed (the owner removed that step); older receipts
      // and any driver who still signs keep it.
      const shop = await tx.customer.findUnique({
        where: { id: c.customerId },
      });
      check(shop?.active, "Shop not found or inactive", 422);
      const amount = receiptAmount(c.kg, c.rate);
      check(amount.gt(0), "Total must be above 0", 422);
      check(
        receiptDue(amount, c.cash, c.upi).gte(0),
        "Cash + UPI cannot be more than the total",
        422,
      );
      const [rate] = await tx.$queryRaw<{ rate: Prisma.Decimal }[]>`
        SELECT rate FROM "ShopRate" WHERE "customerId"=${shop.id} ORDER BY "createdAt" DESC LIMIT 1`;
      const id = randomUUID();
      const number = await nextNumber(tx, "R");
      await tx.deliveryReceipt.create({
        data: {
          id,
          number,
          requestId: c.requestId,
          customerId: shop.id,
          driverId: who,
          enteredBy: actor.id,
          date: day,
          kg: c.kg,
          rate: c.rate,
          shopRate: rate?.rate ?? null,
          amount,
          cash: c.cash,
          upi: c.upi,
          upiRef: D(c.upi).gt(0) ? c.upiRef : "",
          signature: c.signature ?? null,
          paperSigned: c.paperSigned && !c.signature,
          paperPhoto:
            c.paperSigned && !c.signature ? (c.paperPhoto ?? null) : null,
          signedBy: c.signedBy,
          vehicle: c.vehicle ?? "",
          birds: c.birds ?? null,
          note: c.note,
        },
      });
      await enqueueNotification(
        tx,
        "DELIVERY_RECEIPT",
        shop.id,
        "DeliveryReceipt",
        id,
        "DELIVERY_RECEIPT:" + id,
        actor.id,
      );
      return { id, number, amount: amount.toFixed(2) };
    }
    case "cancelReceipt": {
      ownerOnly();
      const r = await tx.deliveryReceipt.findUnique({ where: { id: c.id } });
      check(r && !r.cancelledAt, "Receipt not found or already cancelled", 409);
      await tx.deliveryReceipt.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "createTraderReceipt": {
      ownerOnly();
      // One request id for the whole receipt; each row gets its own, derived.
      const part = (k: string) => {
        const h = createHash("sha256").update(c.requestId + ":" + k).digest("hex");
        return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
      };
      const again = await tx.deliveryReceipt.findUnique({
        where: { requestId: part("0") },
      });
      if (again) return { batch: again.batch, repeated: true };
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-trader:" + c.traderId}))`;
      const trader = await findTrader(tx, c.traderId);
      check(trader.active || !!c.replacesBatch, "This trader is inactive", 422);
      if (c.replacesBatch) {
        // Edit: the old lines and the money received with them are kept as
        // "Edited"; the corrected receipt keeps the same bill number.
        const old = await tx.deliveryReceipt.findFirst({
          where: { batch: c.replacesBatch, cancelledAt: null },
        });
        check(old, "This receipt was already edited or deleted. Refresh the page.", 409);
        const owner = await tx.customer.findUnique({ where: { id: old.customerId } });
        check(owner?.traderId === trader.id, "Receipt belongs to another trader", 422);
        const data = { cancelledAt: new Date(), cancelledBy: actor.id, cancelReason: "Edited" };
        await tx.deliveryReceipt.updateMany({ where: { batch: c.replacesBatch, cancelledAt: null }, data });
        await tx.duePayment.updateMany({ where: { batch: c.replacesBatch, cancelledAt: null }, data });
      }
      const { who, day } = await entryFor(tx, actor, admin, undefined, c.date);
      const account = await traderAccount(tx, trader);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-shop:" + account.id}))`;
      const batch = c.replacesBatch ?? (await nextNumber(tx, "T"));
      let total = D(0);
      for (const [i, l] of c.lines.entries()) {
        const amount = receiptAmount(l.kg, l.rate);
        check(amount.gt(0), "Each line must be above ₹0", 422);
        total = total.plus(amount);
        await tx.deliveryReceipt.create({
          data: {
            id: randomUUID(),
            number: await nextNumber(tx, "R"),
            requestId: part(String(i)),
            customerId: account.id,
            driverId: who,
            enteredBy: actor.id,
            date: day,
            kg: l.kg,
            rate: l.rate,
            amount,
            cash: 0,
            upi: 0,
            birds: l.birds ?? null,
            deliveredAt: l.deliveredAt,
            batch,
            note: c.note,
          },
        });
      }
      const paid = D(c.cash).plus(c.upi);
      if (paid.gt(0)) {
        // Received now: may also clear his old balance; extra is kept as advance.
        await tx.duePayment.create({
          data: {
            id: randomUUID(),
            number: await nextNumber(tx, "P"),
            requestId: part("pay"),
            customerId: account.id,
            collectorId: who,
            enteredBy: actor.id,
            date: day,
            cash: c.cash,
            upi: c.upi,
            upiRef: D(c.upi).gt(0) ? c.upiRef : "",
            note: `With trader receipt ${batch}`,
            batch,
          },
        });
      }
      return { batch, total: total.toFixed(2) };
    }
    case "cancelTraderReceipt": {
      ownerOnly();
      const data = {
        cancelledAt: new Date(),
        cancelledBy: actor.id,
        cancelReason: c.reason,
      };
      const lines = await tx.deliveryReceipt.updateMany({
        where: { batch: c.batch, cancelledAt: null },
        data,
      });
      check(lines.count > 0, "Receipt not found or already deleted", 409);
      await tx.duePayment.updateMany({
        where: { batch: c.batch, cancelledAt: null },
        data,
      });
      return { batch: c.batch };
    }
    case "changeReceiptRate": {
      ownerOnly();
      const again = await tx.deliveryReceipt.findUnique({
        where: { requestId: c.requestId },
      });
      if (again) return { id: again.id, number: again.number, repeated: true };
      const r = await tx.deliveryReceipt.findUnique({ where: { id: c.id } });
      check(r && !r.cancelledAt, "Receipt not found or already deleted", 409);
      check(!D(r.rate).eq(c.rate), "That is already the rate", 422);
      const amount = receiptAmount(r.kg.toString(), c.rate);
      check(
        receiptDue(amount, r.cash.toString(), r.upi.toString()).gte(0),
        "Already paid more than the new total. Delete the receipt instead.",
        422,
      );
      const id = randomUUID();
      const number = await nextNumber(tx, "R");
      await tx.deliveryReceipt.update({
        where: { id: r.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: `Rate changed from ₹${r.rate} to ₹${c.rate}: now ${number}`,
        },
      });
      await tx.deliveryReceipt.create({
        data: {
          id,
          number,
          requestId: c.requestId,
          customerId: r.customerId,
          driverId: r.driverId,
          enteredBy: actor.id,
          date: r.date,
          kg: r.kg,
          rate: c.rate,
          shopRate: r.shopRate,
          amount,
          cash: r.cash,
          upi: r.upi,
          upiRef: r.upiRef,
          signature: r.signature,
          paperSigned: r.paperSigned,
          paperPhoto: r.paperPhoto,
          signedBy: r.signedBy,
          vehicle: r.vehicle,
          birds: r.birds,
          deliveredAt: r.deliveredAt,
          batch: r.batch,
          note: [r.note, `Replaces ${r.number} (rate ₹${r.rate})`]
            .filter(Boolean)
            .join(" · "),
        },
      });
      await enqueueNotification(
        tx,
        "DELIVERY_RECEIPT",
        r.customerId,
        "DeliveryReceipt",
        id,
        "DELIVERY_RECEIPT:" + id,
        actor.id,
      );
      return { id, number, amount: amount.toFixed(2) };
    }
    case "collectDue": {
      const old = await tx.duePayment.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) {
        check(
          (old.enteredBy ?? old.collectorId) === actor.id,
          "Request belongs to another user",
          409,
        );
        return { id: old.id, number: old.number, repeated: true };
      }
      const entry = await entryFor(tx, actor, admin, c.collectorId, c.date);
      const paid = D(c.cash).plus(c.upi);
      check(paid.gt(0), "Enter the cash or UPI amount received", 422);
      // Serialise per shop so two collections cannot both pass the due check.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-shop:" + c.customerId}))`;
      const shop = await tx.customer.findUnique({
        where: { id: c.customerId },
      });
      check(shop, "Shop not found", 404);
      // Extra money (₹10 on ₹14,490) is kept as advance: the due goes below
      // zero and comes off the next bill.
      const due = await shopDue(shop.id, tx);
      const id = randomUUID();
      const number = await nextNumber(tx, "P");
      await tx.duePayment.create({
        data: {
          id,
          number,
          requestId: c.requestId,
          customerId: shop.id,
          collectorId: entry.who,
          enteredBy: actor.id,
          date: entry.day,
          cash: c.cash,
          upi: c.upi,
          upiRef: D(c.upi).gt(0) ? c.upiRef : "",
          note: c.note,
        },
      });
      await enqueueNotification(
        tx,
        "PAYMENT_CONFIRMATION",
        shop.id,
        "DuePayment",
        id,
        "PAYMENT_CONFIRMATION:due:" + id,
        actor.id,
      );
      return { id, number, due: due.minus(paid).toFixed(2) };
    }
    case "cancelDuePayment": {
      ownerOnly();
      const p = await tx.duePayment.findUnique({ where: { id: c.id } });
      check(p && !p.cancelledAt, "Payment not found or already cancelled", 409);
      await tx.duePayment.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "addExpense": {
      const old = await tx.driverExpense.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, repeated: true };
      const { who: driverId, day } = await entryFor(
        tx,
        actor,
        admin,
        c.driverId,
        c.date,
      );
      return tx.driverExpense.create({
        data: {
          id: randomUUID(),
          requestId: c.requestId,
          driverId,
          date: day,
          category: c.category,
          amount: c.amount,
          note: c.note,
          // Edited without a new photo: keep the old one.
          photo:
            c.photo ??
            (c.replaces
              ? ((await tx.driverExpense.findUnique({ where: { id: c.replaces }, select: { photo: true } }))?.photo ?? null)
              : null),
          actorId: actor.id,
        },
        select: { id: true },
      });
    }
    case "cancelExpense": {
      ownerOnly();
      const e = await tx.driverExpense.findUnique({ where: { id: c.id } });
      check(e && !e.cancelledAt, "Expense not found or already cancelled", 409);
      await tx.driverExpense.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "giveAdvance": {
      ownerOnly();
      const old = await tx.driverCash.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, repeated: true };
      await findDriver(tx, c.driverId);
      const adv = await entryFor(tx, actor, admin, c.driverId, c.date);
      const now = new Date();
      return tx.driverCash.create({
        data: {
          id: randomUUID(),
          requestId: c.requestId,
          driverId: c.driverId,
          kind: "ADVANCE",
          amount: c.amount,
          date: adv.day,
          note: c.note,
          actorId: actor.id,
          confirmedAt: now,
          confirmedBy: actor.id,
        },
        select: { id: true },
      });
    }
    case "handover": {
      const old = await tx.driverCash.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, repeated: true };
      const driverId = c.driverId ?? actor.id;
      const { day: handDay } = await entryFor(
        tx,
        actor,
        admin,
        driverId,
        c.date,
      );
      // The owner can record cash received directly; it counts at once.
      const byOwner = driverId !== actor.id;
      if (byOwner) {
        ownerOnly();
        await findDriver(tx, driverId);
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-driver:" + driverId}))`;
      const inHand = await driverCashInHand(driverId, tx);
      const [pending] = await tx.$queryRaw<{ p: Prisma.Decimal | null }[]>`
        SELECT sum(amount) p FROM "DriverCash" WHERE "driverId"=${driverId} AND kind='HANDOVER' AND "confirmedAt" IS NULL AND "cancelledAt" IS NULL`;
      const free = inHand.minus(pending?.p ?? 0);
      check(
        D(c.amount).lte(free),
        `More than the cash being held (₹${free.toFixed(2)})`,
        422,
      );
      const now = new Date();
      return tx.driverCash.create({
        data: {
          id: randomUUID(),
          requestId: c.requestId,
          driverId,
          kind: "HANDOVER",
          amount: c.amount,
          date: handDay,
          note: c.note,
          actorId: actor.id,
          confirmedAt: byOwner ? now : null,
          confirmedBy: byOwner ? actor.id : null,
        },
        select: { id: true },
      });
    }
    case "confirmReceipt": {
      // For a shop that said OK on the phone instead of tapping the link.
      ownerOnly();
      const r = await tx.deliveryReceipt.findUnique({ where: { id: c.id } });
      check(
        r && !r.cancelledAt && !r.confirmedAt,
        "Receipt not found, cancelled or already confirmed",
        409,
      );
      await tx.deliveryReceipt.update({
        where: { id: c.id },
        data: { confirmedAt: new Date(), confirmedVia: "OWNER" },
      });
      return { id: c.id };
    }
    case "confirmHandover": {
      ownerOnly();
      const x = await tx.driverCash.findUnique({ where: { id: c.id } });
      check(
        x?.kind === "HANDOVER" && !x.confirmedAt && !x.cancelledAt,
        "Handover not found or already handled",
        409,
      );
      await tx.driverCash.update({
        where: { id: c.id },
        data: { confirmedAt: new Date(), confirmedBy: actor.id },
      });
      return { id: c.id };
    }
    case "cancelCash": {
      const x = await tx.driverCash.findUnique({ where: { id: c.id } });
      check(x && !x.cancelledAt, "Entry not found or already cancelled", 409);
      // A driver may withdraw his own handover until the owner confirms it.
      check(
        admin ||
          (x.driverId === actor.id && x.kind === "HANDOVER" && !x.confirmedAt),
        "Only the owner can cancel this",
        403,
      );
      await tx.driverCash.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "addDriver": {
      check(actor.role === "OWNER", "Only the owner can add drivers", 403);
      if (!c.email) {
        check(!c.password, "Enter a login email for the password", 422);
        return { id: await addDriverWithoutLogin(tx, c.name) };
      }
      check(!!c.password, "Set a password (12+ characters)", 422);
      check(
        !(await tx.user.findUnique({ where: { email: c.email } })),
        "A login with this email already exists",
        409,
      );
      const id = randomUUID();
      await tx.user.create({
        data: {
          id,
          name: c.name,
          email: c.email,
          role: "DRIVER",
          emailVerified: true,
        },
      });
      await tx.account.create({
        data: {
          id: randomUUID(),
          accountId: id,
          providerId: "credential",
          userId: id,
          password: await hashPassword(c.password!),
        },
      });
      return { id };
    }
    case "setDriverActive": {
      check(actor.role === "OWNER", "Only the owner can change logins", 403);
      check(c.id !== actor.id, "You cannot turn off your own login", 422);
      const u = await tx.user.findUnique({ where: { id: c.id } });
      check(u?.role === "DRIVER", "Driver not found", 404);
      await tx.user.update({ where: { id: c.id }, data: { active: c.active } });
      if (!c.active) await tx.session.deleteMany({ where: { userId: c.id } });
      return { id: c.id };
    }
    case "saveSettings": {
      check(actor.role === "OWNER", "Only the owner can change settings", 403);
      check(
        !c.showUpiQr || !!c.upiId,
        'Enter your UPI ID, or untick "Show the UPI QR"',
        422,
      );
      check(
        !c.showBank || (!!c.accountNumber && !!c.ifsc),
        'Enter the account number and IFSC, or untick "Print bank details"',
        422,
      );
      const { type: _type, ...data } = c;
      void _type;
      await tx.businessSetting.upsert({
        where: { id: "main" },
        create: { id: "main", ...data, updatedBy: actor.id },
        update: { ...data, updatedBy: actor.id, updatedAt: new Date() },
      });
      return { id: "main" };
    }
    case "addStaff":
    case "updateStaff": {
      ownerOnly();
      const userId = c.userId || null;
      if (userId) {
        const u = await tx.user.findUnique({ where: { id: userId } });
        check(u?.role === "DRIVER", "Login not found", 404);
        const other = await tx.staff.findUnique({ where: { userId } });
        check(
          !other || (c.type === "updateStaff" && other.id === c.id),
          "This login is already linked to someone else",
          409,
        );
      }
      const data = {
        name: c.name,
        role: c.role,
        mobile: c.mobile,
        monthlySalary: c.monthlySalary,
        absentCut: c.absentCut,
        joinedOn: c.joinedOn,
        userId,
      };
      if (c.type === "addStaff") {
        // A driver added from Staff is also a driver for receipts (no login).
        if (c.asDriver && c.role === "DRIVER" && !userId)
          data.userId = await addDriverWithoutLogin(tx, c.name);
        const id = randomUUID();
        await tx.staff.create({ data: { id, ...data } });
        return { id };
      }
      check(
        await tx.staff.findUnique({ where: { id: c.id } }),
        "Staff not found",
        404,
      );
      await tx.staff.update({
        where: { id: c.id },
        data: { ...data, active: c.active, updatedAt: new Date() },
      });
      return { id: c.id };
    }
    case "setAbsent": {
      ownerOnly();
      const s = await tx.staff.findUnique({ where: { id: c.staffId } });
      check(s, "Staff not found", 404);
      check(c.date <= businessDate(), "The date cannot be in the future", 422);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"book-absent:" + c.staffId + c.date}))`;
      const current = await tx.staffAbsence.findFirst({
        where: { staffId: c.staffId, date: c.date, cancelledAt: null },
      });
      if (c.absent && !current) {
        const id = randomUUID();
        await tx.staffAbsence.create({
          data: { id, staffId: c.staffId, date: c.date, actorId: actor.id },
        });
        return { id };
      }
      if (!c.absent && current) {
        await tx.staffAbsence.update({
          where: { id: current.id },
          data: { cancelledAt: new Date(), cancelledBy: actor.id },
        });
      }
      return { id: current?.id ?? "-" };
    }
    case "addSalaryEntry": {
      ownerOnly();
      const old = await tx.salaryEntry.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, repeated: true };
      check(
        await tx.staff.findUnique({ where: { id: c.staffId } }),
        "Staff not found",
        404,
      );
      check(
        c.kind !== "DEDUCTION" || c.note.length >= 3,
        "Write why the amount is cut",
        422,
      );
      check(c.date <= businessDate(), "The date cannot be in the future", 422);
      return tx.salaryEntry.create({
        data: {
          id: randomUUID(),
          requestId: c.requestId,
          staffId: c.staffId,
          kind: c.kind,
          amount: c.amount,
          date: c.date,
          month: c.month,
          note: c.note,
          actorId: actor.id,
        },
        select: { id: true },
      });
    }
    case "createPurchase": {
      ownerOnly();
      const old = await tx.bookPurchase.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, number: old.number, repeated: true };
      const { day } = await entryFor(tx, actor, admin, undefined, c.date);
      const amount = receiptAmount(c.kg, c.rate);
      check(amount.gt(0), "Total must be above 0", 422);
      check(
        receiptDue(amount, c.cash, c.upi).gte(0),
        "Cash + UPI cannot be more than the total",
        422,
      );
      const id = randomUUID();
      const number = await nextNumber(tx, "B");
      await tx.bookPurchase.create({
        data: {
          id,
          number,
          requestId: c.requestId,
          date: day,
          supplier: c.supplier,
          kg: c.kg,
          birds: c.birds ?? null,
          rate: c.rate,
          amount,
          cash: c.cash,
          upi: c.upi,
          note: c.note,
          actorId: actor.id,
        },
      });
      return { id, number, amount: amount.toFixed(2) };
    }
    case "cancelPurchase": {
      ownerOnly();
      const p = await tx.bookPurchase.findUnique({ where: { id: c.id } });
      check(
        p && !p.cancelledAt,
        "Purchase not found or already cancelled",
        409,
      );
      await tx.bookPurchase.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "addBusinessExpense": {
      ownerOnly();
      const old = await tx.businessExpense.findUnique({
        where: { requestId: c.requestId },
      });
      if (old) return { id: old.id, repeated: true };
      const { day } = await entryFor(tx, actor, admin, undefined, c.date);
      return tx.businessExpense.create({
        data: {
          id: randomUUID(),
          requestId: c.requestId,
          date: day,
          // "rent" and "Rent" are the same category.
          category: c.category.charAt(0).toUpperCase() + c.category.slice(1),
          amount: c.amount,
          paidVia: c.paidVia,
          vehicle: c.vehicle ?? "",
          note: c.note,
          // Edited without a new photo: keep the old one.
          photo:
            c.photo ??
            (c.replaces
              ? ((await tx.businessExpense.findUnique({ where: { id: c.replaces }, select: { photo: true } }))?.photo ?? null)
              : null),
          actorId: actor.id,
        },
        select: { id: true },
      });
    }
    case "cancelBusinessExpense": {
      ownerOnly();
      const e = await tx.businessExpense.findUnique({ where: { id: c.id } });
      check(e && !e.cancelledAt, "Expense not found or already cancelled", 409);
      await tx.businessExpense.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
    case "cancelSalaryEntry": {
      ownerOnly();
      const e = await tx.salaryEntry.findUnique({ where: { id: c.id } });
      check(e && !e.cancelledAt, "Entry not found or already cancelled", 409);
      await tx.salaryEntry.update({
        where: { id: c.id },
        data: {
          cancelledAt: new Date(),
          cancelledBy: actor.id,
          cancelReason: c.reason,
        },
      });
      return { id: c.id };
    }
  }
}
