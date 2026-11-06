import { createHash, randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { envelopeSchema, check, type Command } from "./validation";
import { D, sum, checkedQuantity, lineValue, businessDate } from "./math";
import { enqueueNotification } from "../integrations/whatsapp/service";
type Tx = Prisma.TransactionClient;
type Actor = { id: string; role: string };
const serialise = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
const reference = (prefix: string) =>
  prefix + "-" + randomUUID().slice(0, 12).toUpperCase();
const readRoles = ["OWNER", "SALES", "ACCOUNTANT"];
export const commandRoles: Record<Command["type"], readonly string[]> = {
  scanHistoricalExceptions: ["OWNER"],
  reviewException: ["OWNER"],
  saveCustomer: ["OWNER", "SALES"],
  saveSupplier: ["OWNER"],
  saveProduct: ["OWNER"],
  setCustomerRate: ["OWNER"],
  saveOrder: ["OWNER", "SALES"],
  confirmOrder: ["OWNER", "SALES"],
  reserveOrder: ["OWNER", "SALES"],
  cancelOrder: ["OWNER", "SALES"],
  savePurchase: ["OWNER"],
  postReceipt: ["OWNER"],
  adjustStock: ["OWNER"],
  createTrip: ["OWNER"],
  planDispatch: ["OWNER"],
  confirmDispatch: ["OWNER"],
  cancelDispatch: ["OWNER"],
  deliver: ["OWNER", "DRIVER"],
  receiveReturn: ["OWNER"],
  resolveShortage: ["OWNER"],
};
export function mayRead(role: string, resource: string) {
  if (["exceptions", "billing-readiness"].includes(resource))
    return ["OWNER", "ACCOUNTANT"].includes(role);
  if (["trips", "deliveries"].includes(resource))
    return ["OWNER", "DRIVER", "ACCOUNTANT"].includes(role);
  if (["suppliers", "purchases"].includes(resource))
    return ["OWNER", "ACCOUNTANT"].includes(role);
  return readRoles.includes(role);
}
async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entityId: string,
  requestId: string,
) {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      action,
      entityType: "Trading",
      entityId,
      requestId,
    },
  });
}
function checkWeight(
  unit: string,
  quantity: Prisma.Decimal,
  measured?: string,
) {
  check(
    unit !== "KG" || measured === undefined || quantity.eq(measured),
    "For KG products, actual measured weight must equal the recorded quantity",
    422,
  );
}
function versionCheck(record: { version: number } | null, version?: number) {
  check(record, "Record not found", 404);
  check(
    version === record.version,
    "This record changed. Reload before saving.",
  );
}
async function lock(tx: Tx) {
  const locked =
    await tx.$executeRaw`UPDATE "TradingLock" SET revision=revision+1 WHERE id='trading'`;
  check(
    locked === 1,
    "Trading lock is missing. Apply database migrations.",
    503,
  );
}
export async function stockBalance(tx: Tx, productId: string, lotId?: string) {
  const moves = await tx.stockMovement.groupBy({
    by: ["from", "to"],
    where: { productId, ...(lotId ? { lotId } : {}) },
    _sum: { quantity: true },
  });
  const buckets = {
    WAREHOUSE: D(0),
    TRANSIT: D(0),
    RETURN_PENDING: D(0),
    DELIVERED: D(0),
    WASTE: D(0),
    EXTERNAL: D(0),
  };
  for (const m of moves) {
    buckets[m.from] = buckets[m.from].minus(m._sum.quantity ?? 0);
    buckets[m.to] = buckets[m.to].plus(m._sum.quantity ?? 0);
  }
  const reservations = await tx.stockReservation.aggregate({
    where: { productId },
    _sum: { quantity: true },
  });
  const reserved = D(reservations._sum.quantity ?? 0);
  return { ...buckets, reserved, available: buckets.WAREHOUSE.minus(reserved) };
}
async function move(
  tx: Tx,
  actor: Actor,
  data: {
    productId: string;
    lotId: string;
    from: "EXTERNAL" | "WAREHOUSE" | "TRANSIT" | "RETURN_PENDING";
    to:
      | "WAREHOUSE"
      | "TRANSIT"
      | "RETURN_PENDING"
      | "DELIVERED"
      | "WASTE"
      | "EXTERNAL";
    quantity: Prisma.Decimal;
    kind: string;
    sourceId: string;
    reason: string;
    postingKey: string;
    dispatchItemId?: string;
  },
) {
  check(data.quantity.gt(0), "Movement quantity must be positive");
  return tx.stockMovement.create({ data: { ...data, actorId: actor.id } });
}
async function transferLots(
  tx: Tx,
  actor: Actor,
  data: {
    productId: string;
    from: "WAREHOUSE" | "TRANSIT" | "RETURN_PENDING";
    to:
      | "WAREHOUSE"
      | "TRANSIT"
      | "RETURN_PENDING"
      | "DELIVERED"
      | "WASTE"
      | "EXTERNAL";
    quantity: Prisma.Decimal;
    kind: string;
    sourceId: string;
    reason: string;
    key: string;
    dispatchItemId?: string;
  },
) {
  let remaining = data.quantity;
  if (remaining.eq(0)) return;
  const lots = await tx.stockLot.findMany({
    where: { productId: data.productId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  for (const lot of lots) {
    let available: ReturnType<typeof D>;
    if (data.dispatchItemId && data.from !== "WAREHOUSE") {
      const movements = await tx.stockMovement.findMany({
        where: { lotId: lot.id, dispatchItemId: data.dispatchItemId },
      });
      available = sum(
        movements.filter((m) => m.to === data.from).map((m) => m.quantity),
      ).minus(
        sum(
          movements.filter((m) => m.from === data.from).map((m) => m.quantity),
        ),
      );
    } else
      available = (await stockBalance(tx, data.productId, lot.id))[data.from];
    const take = Prisma.Decimal.min(available, remaining);
    if (take.lte(0)) continue;
    await move(tx, actor, {
      productId: data.productId,
      lotId: lot.id,
      from: data.from,
      to: data.to,
      quantity: take,
      kind: data.kind,
      sourceId: data.sourceId,
      reason: data.reason,
      postingKey: data.key + ":" + lot.id,
      dispatchItemId: data.dispatchItemId,
    });
    remaining = remaining.minus(take);
    if (remaining.eq(0)) break;
  }
  check(remaining.eq(0), "Insufficient stock in " + data.from);
}
async function itemProgress(tx: Tx, itemId: string) {
  const loads = await tx.dispatchItem.findMany({
    where: { orderItemId: itemId, dispatch: { status: "CONFIRMED" } },
    include: { delivery: { include: { discrepancies: true } } },
  });
  let delivered = D(0),
    inTransit = D(0);
  for (const l of loads) {
    const moves = await tx.stockMovement.groupBy({
      by: ["from", "to"],
      where: { dispatchItemId: l.id },
      _sum: { quantity: true },
    });
    delivered = delivered
      .plus(
        sum(
          moves
            .filter((m) => m.to === "DELIVERED")
            .map((m) => m._sum.quantity ?? 0),
        ),
      )
      .minus(
        sum(
          moves
            .filter((m) => m.from === "DELIVERED")
            .map((m) => m._sum.quantity ?? 0),
        ),
      );
    if (!l.delivery) inTransit = inTransit.plus(l.quantity);
    else {
      const unresolved = l.delivery.discrepancies.filter(
        (d) => ["UNRESOLVED", "LOST"].includes(d.kind) && !d.resolvedAt,
      );
      inTransit = inTransit.plus(sum(unresolved.map((d) => d.quantity)));
    }
  }
  return { delivered, inTransit, loads };
}
async function reserve(tx: Tx, orderId: string) {
  const order = await tx.salesOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { where: { voided: false } } },
  });
  for (const item of order.items) {
    const progress = await itemProgress(tx, item.id);
    const current = await tx.stockReservation.findUnique({
      where: { orderItemId: item.id },
    });
    const balance = await stockBalance(tx, item.productId);
    const need = Prisma.Decimal.max(
      D(0),
      item.quantity.minus(progress.delivered).minus(progress.inTransit),
    );
    const amount = Prisma.Decimal.min(
      need,
      balance.available.plus(current?.quantity ?? 0),
    );
    await tx.stockReservation.upsert({
      where: { orderItemId: item.id },
      create: {
        orderItemId: item.id,
        productId: item.productId,
        quantity: amount,
      },
      update: { quantity: amount },
    });
  }
}
async function orderSnapshot(tx: Tx, id: string) {
  return tx.salesOrder.findUniqueOrThrow({
    where: { id },
    include: { items: { where: { voided: false } } },
  });
}
async function history(
  tx: Tx,
  actor: Actor,
  id: string,
  action: string,
  reason: string,
) {
  await tx.orderHistory.create({
    data: {
      orderId: id,
      action,
      reason,
      actorId: actor.id,
      snapshot: serialise(await orderSnapshot(tx, id)),
    },
  });
}
async function refreshOrder(tx: Tx, id: string) {
  const order = await orderSnapshot(tx, id);
  if (order.status === "CANCELLED") return;
  let qty = D(0),
    delivered = D(0),
    transit = D(0),
    hadLoad = false,
    hadDelivery = false,
    exception = false;
  for (const i of order.items) {
    qty = qty.plus(i.quantity);
    const p = await itemProgress(tx, i.id);
    delivered = delivered.plus(p.delivered);
    transit = transit.plus(p.inTransit);
    hadLoad ||= p.loads.length > 0;
    hadDelivery ||= p.loads.some((l) => !!l.delivery);
    exception ||= p.loads.some((l) =>
      l.delivery?.discrepancies.some(
        (d) => ["UNRESOLVED", "LOST"].includes(d.kind) && !d.resolvedAt,
      ),
    );
  }
  const status = exception
    ? "EXCEPTION"
    : delivered.gte(qty)
      ? "DELIVERED"
      : hadDelivery
        ? "PARTIALLY_DELIVERED"
        : hadLoad
          ? delivered.plus(transit).gte(qty)
            ? "DISPATCHED"
            : "PARTIALLY_DISPATCHED"
          : "CONFIRMED";
  await tx.salesOrder.update({
    where: { id },
    data: { status, version: { increment: 1 } },
  });
}
async function refreshTrip(tx: Tx, tripId: string) {
  const trip = await tx.trip.findUniqueOrThrow({
    where: { id: tripId },
    include: {
      dispatches: {
        where: { status: "CONFIRMED" },
        include: { items: { include: { delivery: true } } },
      },
    },
  });
  const items = trip.dispatches.flatMap((d) => d.items);
  const count = items.filter((i) => !!i.delivery).length;
  await tx.trip.update({
    where: { id: tripId },
    data: {
      status:
        items.length && count === items.length
          ? "COMPLETED"
          : count
            ? "IN_PROGRESS"
            : items.length
              ? "LOADED"
              : "PLANNED",
    },
  });
}
export async function executeTrading(actorId: string, input: unknown) {
  const envelope = envelopeSchema.parse(input);
  const c = envelope.command;
  const hash = createHash("sha256").update(JSON.stringify(c)).digest("hex");
  return db.$transaction(
    async (tx) => {
      await lock(tx);
      const actor = await tx.user.findUnique({ where: { id: actorId } });
      check(actor?.active, "Unauthorised", 401);
      check(commandRoles[c.type].includes(actor.role), "Forbidden", 403);
      const prior = await tx.tradingOperation.findUnique({
        where: { requestId: envelope.requestId },
      });
      if (prior) {
        check(
          prior.actorId === actor.id && prior.payloadHash === hash,
          "Idempotency key already used for another request",
        );
        return prior.result;
      }
      const result = await executeCommand(tx, actor, c, envelope.requestId);
      await audit(
        tx,
        actor,
        c.type,
        String((result as { id?: string }).id ?? envelope.requestId),
        envelope.requestId,
      );
      const value = serialise(result);
      await tx.tradingOperation.create({
        data: {
          requestId: envelope.requestId,
          actorId: actor.id,
          command: c.type,
          payloadHash: hash,
          result: value,
        },
      });
      return value;
    },
    { maxWait: 15000, timeout: 30000, isolationLevel: "ReadCommitted" },
  );
}
async function executeCommand(
  tx: Tx,
  actor: Actor,
  c: Command,
  key: string,
): Promise<unknown> {
  switch (c.type) {
    case "scanHistoricalExceptions": {
      const [result] = await tx.$queryRaw<
        { count: number }[]
      >`SELECT register_historical_exceptions() AS count`;
      return { id: key, flagged: result.count };
    }
    case "reviewException": {
      const issue = await tx.historicalException.findUnique({
        where: { id: c.exceptionId },
        include: {
          reviews: { orderBy: { sequence: "desc" }, take: 1 },
          delivery: { include: { dispatchItem: { include: { item: true } } } },
        },
      });
      check(issue, "Exception not found", 404);
      const prior = issue.reviews[0];
      check(
        (prior?.sequence ?? 0) === c.expectedSequence,
        "Review changed. Reload before deciding.",
      );
      check(
        c.decision === "START" ? !prior : prior?.status === "UNDER_REVIEW",
        "Start review first; completed decisions are immutable",
      );
      check(
        c.decision !== "QUARANTINE_FIXTURE" ||
          ["AUTOMATED_TEST", "SYNTHETIC_DEVELOPMENT", "SEED"].includes(
            issue.origin,
          ),
        "Unknown or real records cannot be quarantined as test fixtures",
      );
      check(
        c.decision !== "APPROVE_LOSS" || issue.kind === "UNAUTHORISED_LOSS",
        "Select a historical loss",
      );
      if (c.decision === "CORRECT_KG") {
        check(
          issue.kind === "KG_CONFLICT" && c.correctedQuantity !== undefined,
          "KG correction requires verified quantity",
          422,
        );
        const moves = await tx.stockMovement.findMany({
          where: { dispatchItemId: issue.delivery.dispatchItemId },
        });
        const amount = sum(
          moves.filter((m) => m.to === "DELIVERED").map((m) => m.quantity),
        ).minus(
          sum(
            moves.filter((m) => m.from === "DELIVERED").map((m) => m.quantity),
          ),
        );
        check(
          D(c.correctedQuantity).lte(amount),
          "Increased delivery requires a separately verified fulfilment; this review supports measurement confirmation or reductions",
          422,
        );
      } else
        check(
          c.correctedQuantity === undefined,
          "Only KG corrections accept a corrected quantity",
          422,
        );
      const review = await tx.exceptionReview.create({
        data: {
          exceptionId: issue.id,
          sequence: c.expectedSequence + 1,
          status:
            c.decision === "START"
              ? "UNDER_REVIEW"
              : c.decision === "REJECT"
                ? "REJECTED"
                : "RESOLVED",
          decision: c.decision,
          beforeQuantity: 0,
          correctedQuantity: c.correctedQuantity,
          originalValues: {},
          reason: c.reason,
          evidence: c.evidence,
          reviewerId: actor.id,
          requestId: key,
        },
      });
      if (c.decision !== "START") {
        await refreshOrder(tx, issue.delivery.dispatchItem.item.orderId);
        await history(
          tx,
          actor,
          issue.delivery.dispatchItem.item.orderId,
          "HISTORICAL_REVIEW",
          c.reason + "; review " + review.id,
        );
      }
      return review;
    }
    case "saveCustomer": {
      const old = c.id
        ? await tx.customer.findUnique({
            where: { id: c.id },
            include: { addresses: true },
          })
        : null;
      if (c.id) versionCheck(old, c.version);
      if (actor.role !== "OWNER") {
        check(
          c.creditLimit === undefined &&
            c.paymentTermsDays === undefined &&
            c.active === undefined,
          "Only owner can change financial terms or active status",
          403,
        );
      }
      if (c.active === false && old)
        check(
          (await tx.salesOrder.count({
            where: {
              customerId: old.id,
              status: { notIn: ["CANCELLED", "DELIVERED"] },
            },
          })) === 0,
          "Customer has open orders",
        );
      const value = {
        code: c.code,
        name: c.name,
        contact: c.contact,
        mobile: c.mobile,
        whatsapp: c.whatsapp || null,
        billingAddress: c.billingAddress,
        gstin: c.gstin || null,
        ...(c.creditLimit !== undefined ? { creditLimit: c.creditLimit } : {}),
        ...(c.paymentTermsDays !== undefined
          ? { paymentTermsDays: c.paymentTermsDays }
          : {}),
        ...(c.active !== undefined ? { active: c.active } : {}),
      };
      const customer = old
        ? await tx.customer.update({
            where: { id: old.id },
            data: { ...value, version: { increment: 1 } },
          })
        : await tx.customer.create({ data: value });
      const retained = c.addresses.flatMap((a) => (a.id ? [a.id] : []));
      await tx.customerAddress.updateMany({
        where: { customerId: customer.id, id: { notIn: retained } },
        data: { active: false },
      });
      for (const a of c.addresses) {
        if (a.id) {
          check(
            old?.addresses.some((x) => x.id === a.id),
            "Address does not belong to customer",
            422,
          );
          await tx.customerAddress.update({
            where: { id: a.id },
            data: { label: a.label, address: a.address, active: true },
          });
        } else
          await tx.customerAddress.create({
            data: {
              customerId: customer.id,
              label: a.label,
              address: a.address,
            },
          });
      }
      return tx.customer.findUniqueOrThrow({
        where: { id: customer.id },
        include: { addresses: { where: { active: true } } },
      });
    }
    case "saveSupplier": {
      const old = c.id
        ? await tx.supplier.findUnique({ where: { id: c.id } })
        : null;
      if (c.id) versionCheck(old, c.version);
      if (!c.active && old)
        check(
          (await tx.purchase.count({
            where: { supplierId: old.id, status: { not: "RECEIVED" } },
          })) === 0,
          "Supplier has unreceived purchases",
        );
      const value = {
        code: c.code,
        name: c.name,
        contact: c.contact,
        mobile: c.mobile,
        address: c.address,
        gstin: c.gstin || null,
        paymentTermsDays: c.paymentTermsDays,
        active: c.active,
      };
      const supplier = old
        ? await tx.supplier.update({
            where: { id: old.id },
            data: { ...value, version: { increment: 1 } },
          })
        : await tx.supplier.create({ data: value });
      check(
        new Set(c.products.map((p) => p.productId)).size === c.products.length,
        "Duplicate supplied product",
        422,
      );
      for (const p of c.products) {
        const product = await tx.product.findUnique({
          where: { id: p.productId },
        });
        check(product, "Product not found", 404);
        const previous = await tx.supplierProduct.findUnique({
          where: {
            supplierId_productId: {
              supplierId: supplier.id,
              productId: p.productId,
            },
          },
        });
        await tx.supplierProduct.upsert({
          where: {
            supplierId_productId: {
              supplierId: supplier.id,
              productId: p.productId,
            },
          },
          create: { supplierId: supplier.id, ...p },
          update: { purchaseRate: p.purchaseRate },
        });
        await tx.rateHistory.create({
          data: {
            productId: p.productId,
            oldValues: serialise(previous ?? {}),
            newValues: serialise({ ...p, supplierId: supplier.id }),
            reason: "Supplier purchase rate update",
            actorId: actor.id,
          },
        });
      }
      await tx.supplierProduct.deleteMany({
        where: {
          supplierId: supplier.id,
          productId: { notIn: c.products.map((p) => p.productId) },
        },
      });
      return supplier;
    }
    case "saveProduct": {
      const old = c.id
        ? await tx.product.findUnique({ where: { id: c.id } })
        : null;
      if (c.id) versionCheck(old, c.version);
      if (old) {
        check(
          old.unit === c.unit,
          "Product unit is immutable. Create a separate product for another unit.",
          422,
        );
        if (!c.active) {
          check(
            (await tx.salesOrderItem.count({
              where: {
                productId: old.id,
                voided: false,
                order: { status: { notIn: ["DELIVERED", "CANCELLED"] } },
              },
            })) === 0,
            "Product has open orders",
          );
          check(
            (await tx.purchaseItem.count({
              where: {
                productId: old.id,
                voided: false,
                purchase: { status: { not: "RECEIVED" } },
              },
            })) === 0,
            "Product has open purchases",
          );
          const b = await stockBalance(tx, old.id);
          check(
            b.WAREHOUSE.eq(0) && b.TRANSIT.eq(0) && b.RETURN_PENDING.eq(0),
            "Product still has physical stock",
          );
        }
      }
      const value = {
        code: c.code,
        name: c.name,
        description: c.description,
        category: c.category || null,
        unit: c.unit,
        sellingRate: c.sellingRate,
        purchaseRate: c.purchaseRate,
        active: c.active,
      };
      const product = old
        ? await tx.product.update({
            where: { id: old.id },
            data: { ...value, version: { increment: 1 } },
          })
        : await tx.product.create({ data: value });
      await tx.rateHistory.create({
        data: {
          productId: product.id,
          oldValues: serialise(old ?? {}),
          newValues: serialise(product),
          reason: c.reason,
          actorId: actor.id,
        },
      });
      return product;
    }
    case "setCustomerRate": {
      check(
        !c.validTo || c.validTo >= c.validFrom,
        "Rate end date precedes start date",
        422,
      );
      const customer = await tx.customer.findUnique({
        where: { id: c.customerId },
      });
      const product = await tx.product.findUnique({
        where: { id: c.productId },
      });
      check(
        customer?.active && product?.active,
        "Active customer and product required",
        422,
      );
      const old = await tx.customerRate.findMany({
        where: {
          customerId: c.customerId,
          productId: c.productId,
          active: true,
        },
      });
      for (const rate of old) {
        const overlaps =
          rate.validFrom <= (c.validTo ?? "9999-12-31") &&
          (rate.validTo ?? "9999-12-31") >= c.validFrom;
        if (overlaps) {
          check(
            c.validFrom >= rate.validFrom,
            "New rate cannot replace an earlier future schedule; use a later start date",
          );
          if (c.validFrom === rate.validFrom)
            await tx.customerRate.update({
              where: { id: rate.id },
              data: { active: false },
            });
          else {
            const prev = new Date(c.validFrom + "T00:00:00Z");
            prev.setUTCDate(prev.getUTCDate() - 1);
            await tx.customerRate.update({
              where: { id: rate.id },
              data: { validTo: prev.toISOString().slice(0, 10) },
            });
          }
        }
      }
      const rate = await tx.customerRate.create({
        data: {
          customerId: c.customerId,
          productId: c.productId,
          rate: c.rate,
          validFrom: c.validFrom,
          validTo: c.validTo,
          createdBy: actor.id,
        },
      });
      await tx.rateHistory.create({
        data: {
          productId: c.productId,
          customerId: c.customerId,
          oldValues: serialise(old),
          newValues: serialise(rate),
          reason: c.reason,
          actorId: actor.id,
        },
      });
      return rate;
    }
    case "saveOrder": {
      const old = c.id
        ? await tx.salesOrder.findUnique({
            where: { id: c.id },
            include: { items: { include: { dispatchItems: true } } },
          })
        : null;
      if (c.id) {
        versionCheck(old, c.version);
        check(old, "Order not found", 404);
        check(
          ["DRAFT", "CONFIRMED"].includes(old.status),
          "Only unshipped drafts or confirmed orders may be amended",
        );
        if (old.status === "CONFIRMED")
          check(
            actor.role === "OWNER",
            "Owner approval required for confirmed order amendment",
            403,
          );
        check(
          old.items.every((i) => i.dispatchItems.length === 0),
          "An order with a dispatch plan cannot be amended",
        );
      }
      const customer = await tx.customer.findUnique({
        where: { id: c.customerId },
      });
      const address = await tx.customerAddress.findUnique({
        where: { id: c.addressId },
      });
      check(
        customer?.active &&
          address?.active &&
          address.customerId === c.customerId,
        "Select an active customer delivery address",
        422,
      );
      check(
        new Set(c.items.map((i) => i.productId)).size === c.items.length,
        "Combine duplicate product lines",
        422,
      );
      const lines = [];
      for (const item of c.items) {
        const product = await tx.product.findUnique({
          where: { id: item.productId },
        });
        check(product?.active, "Active product required", 422);
        const q = checkedQuantity(product.unit, item.quantity);
        const rate = await tx.customerRate.findFirst({
          where: {
            customerId: c.customerId,
            productId: item.productId,
            active: true,
            validFrom: { lte: c.deliveryDate },
            OR: [{ validTo: null }, { validTo: { gte: c.deliveryDate } }],
          },
          orderBy: { validFrom: "desc" },
        });
        const agreed = item.rate ?? String(rate?.rate ?? product.sellingRate);
        check(
          actor.role === "OWNER" ||
            D(agreed).eq(rate?.rate ?? product.sellingRate),
          "Only owner can override the effective selling rate",
          403,
        );
        lines.push({
          productId: item.productId,
          quantity: q,
          rate: agreed,
          rateSource: item.rate ? "AGREED" : rate ? "CUSTOMER" : "DEFAULT",
          rateLocked: old?.status === "CONFIRMED",
        });
      }
      const value = {
        customerId: c.customerId,
        addressId: c.addressId,
        deliveryAddress: address.address,
        deliveryDate: c.deliveryDate,
        notes: c.notes,
      };
      const order = old
        ? await tx.salesOrder.update({
            where: { id: old.id },
            data: { ...value, version: { increment: 1 } },
          })
        : await tx.salesOrder.create({
            data: { ...value, bookedBy: actor.id, reference: reference("SO") },
          });
      if (old) {
        await tx.stockReservation.updateMany({
          where: { item: { orderId: old.id } },
          data: { quantity: 0 },
        });
        await tx.salesOrderItem.updateMany({
          where: { orderId: old.id },
          data: { voided: true },
        });
      }
      for (const line of lines)
        await tx.salesOrderItem.create({
          data: { orderId: order.id, ...line },
        });
      if (old?.status === "CONFIRMED") await reserve(tx, order.id);
      await history(tx, actor, order.id, old ? "AMENDED" : "BOOKED", c.reason);
      return orderSnapshot(tx, order.id);
    }
    case "confirmOrder":
    case "reserveOrder": {
      const order = await tx.salesOrder.findUnique({
        where: { id: c.id },
        include: { customer: true },
      });
      versionCheck(order, c.version);
      check(order, "Order not found", 404);
      check(order.customer.active, "Customer is inactive");
      if (c.type === "confirmOrder") {
        check(order.status === "DRAFT", "Only a draft can be confirmed");
        await tx.salesOrderItem.updateMany({
          where: { orderId: order.id, voided: false },
          data: { rateLocked: true },
        });
        await tx.salesOrder.update({
          where: { id: order.id },
          data: { status: "CONFIRMED", version: { increment: 1 } },
        });
      } else {
        check(
          !["DRAFT", "DELIVERED", "CANCELLED"].includes(order.status),
          "Order cannot be reserved",
        );
        await tx.salesOrder.update({
          where: { id: order.id },
          data: { version: { increment: 1 } },
        });
      }
      await reserve(tx, order.id);
      await history(
        tx,
        actor,
        order.id,
        c.type,
        "Reserve available warehouse stock; remaining demand is backordered",
      );
      if (c.type === "confirmOrder")
        await enqueueNotification(
          tx,
          "ORDER_CONFIRMATION",
          order.customerId,
          "SalesOrder",
          order.id,
          "ORDER_CONFIRMATION:" + order.id,
        );
      return orderSnapshot(tx, order.id);
    }
    case "cancelOrder": {
      const order = await tx.salesOrder.findUnique({
        where: { id: c.id },
        include: { items: true },
      });
      versionCheck(order, c.version);
      check(order, "Order not found", 404);
      check(
        !["CANCELLED", "DELIVERED"].includes(order.status),
        "Order cannot be cancelled",
      );
      if (order.status !== "DRAFT")
        check(
          actor.role === "OWNER",
          "Owner approval required to cancel confirmed demand",
          403,
        );
      for (const i of order.items)
        check(
          (await itemProgress(tx, i.id)).inTransit.eq(0),
          "Settle all in-transit stock before cancelling",
        );
      check(
        (await tx.dispatchItem.count({
          where: {
            orderItemId: { in: order.items.map((i) => i.id) },
            dispatch: { status: "DRAFT" },
          },
        })) === 0,
        "Cancel draft dispatch plans first",
      );
      await tx.stockReservation.updateMany({
        where: { item: { orderId: order.id } },
        data: { quantity: 0 },
      });
      await tx.salesOrder.update({
        where: { id: order.id },
        data: { status: "CANCELLED", version: { increment: 1 } },
      });
      await history(tx, actor, order.id, "CANCELLED", c.reason);
      return orderSnapshot(tx, order.id);
    }
    case "savePurchase": {
      const old = c.id
        ? await tx.purchase.findUnique({
            where: { id: c.id },
            include: { receipts: true },
          })
        : null;
      if (c.id) {
        versionCheck(old, c.version);
        check(
          old?.receipts.length === 0,
          "A received purchase is immutable; record further receipts or a stock correction",
        );
      }
      const supplier = await tx.supplier.findUnique({
        where: { id: c.supplierId },
      });
      check(supplier?.active, "Active supplier required", 422);
      check(
        new Set(c.items.map((i) => i.productId)).size === c.items.length,
        "Combine duplicate purchase product lines",
        422,
      );
      const lines = [];
      for (const i of c.items) {
        const product = await tx.product.findUnique({
          where: { id: i.productId },
        });
        check(product?.active, "Active product required", 422);
        lines.push({
          ...i,
          quantity: checkedQuantity(product.unit, i.quantity),
        });
      }
      const value = {
        supplierId: c.supplierId,
        supplierReference: c.supplierReference,
        purchaseDate: c.purchaseDate,
        notes: c.notes,
      };
      const purchase = old
        ? await tx.purchase.update({
            where: { id: old.id },
            data: { ...value, version: { increment: 1 } },
          })
        : await tx.purchase.create({
            data: { ...value, reference: reference("PO") },
          });
      if (old)
        await tx.purchaseItem.updateMany({
          where: { purchaseId: old.id },
          data: { voided: true },
        });
      for (const item of lines)
        await tx.purchaseItem.create({
          data: { purchaseId: purchase.id, ...item },
        });
      const snapshot = await tx.purchase.findUniqueOrThrow({
        where: { id: purchase.id },
        include: { items: { where: { voided: false } } },
      });
      await tx.purchaseHistory.create({
        data: {
          purchaseId: purchase.id,
          reason: c.reason,
          snapshot: serialise(snapshot),
          actorId: actor.id,
        },
      });
      return snapshot;
    }
    case "postReceipt": {
      const item = await tx.purchaseItem.findUnique({
        where: { id: c.purchaseItemId },
        include: {
          product: true,
          purchase: {
            include: {
              items: { where: { voided: false }, include: { receipts: true } },
              supplier: true,
            },
          },
          receipts: true,
        },
      });
      check(item && !item.voided, "Purchase item not found", 404);
      check(
        item.product.active && item.purchase.supplier.active,
        "Active supplier and product required",
      );
      const qty = checkedQuantity(item.product.unit, c.quantity);
      const expected = checkedQuantity(item.product.unit, c.expectedQuantity);
      checkWeight(item.product.unit, qty, c.measuredWeightKg);
      const remaining = item.quantity.minus(
        sum(item.receipts.map((r) => r.quantity)),
      );
      check(
        qty.lte(remaining) && expected.lte(remaining),
        "Receipt exceeds unreceived purchase quantity",
      );
      if (!qty.eq(expected))
        check(c.reason.length > 0, "Discrepancy reason required", 422);
      const receipt = await tx.goodsReceipt.create({
        data: {
          purchaseId: item.purchaseId,
          purchaseItemId: item.id,
          quantity: qty,
          expectedQuantity: expected,
          discrepancyReason: c.reason,
          measuredWeightKg: c.measuredWeightKg,
          requestId: key,
          actorId: actor.id,
        },
      });
      const lot = await tx.stockLot.create({
        data: {
          reference: c.lotReference,
          productId: item.productId,
          receiptId: receipt.id,
          unitCost: item.rate,
        },
      });
      await move(tx, actor, {
        productId: item.productId,
        lotId: lot.id,
        from: "EXTERNAL",
        to: "WAREHOUSE",
        quantity: qty,
        kind: "GOODS_RECEIPT",
        sourceId: receipt.id,
        reason: c.reason,
        postingKey: key,
      });
      const allReceived = item.purchase.items.every((i) =>
        sum(i.receipts.map((r) => r.quantity))
          .plus(i.id === item.id ? qty : 0)
          .eq(i.quantity),
      );
      await tx.purchase.update({
        where: { id: item.purchaseId },
        data: {
          status: allReceived ? "RECEIVED" : "PARTIALLY_RECEIVED",
          version: { increment: 1 },
        },
      });
      return { ...receipt, cost: receipt.allocatedCost.toFixed(2) };
    }
    case "adjustStock": {
      const product = await tx.product.findUnique({
        where: { id: c.productId },
      });
      check(product?.active, "Active product required", 422);
      const qty = checkedQuantity(product.unit, c.quantity);
      if (c.kind === "OPENING")
        check(
          c.direction === "IN" &&
            (await tx.stockMovement.count({
              where: { productId: product.id },
            })) === 0,
          "Opening stock only allowed before the first movement",
        );
      if (["DAMAGE", "WASTAGE", "MORTALITY"].includes(c.kind))
        check(c.direction === "OUT", "Loss movements must reduce stock", 422);
      if (c.direction === "IN") {
        check(
          c.unitCost !== undefined && c.lotReference,
          "Inbound adjustments need a lot and explicit unit cost",
          422,
        );
        const lot = await tx.stockLot.create({
          data: {
            reference: c.lotReference,
            productId: product.id,
            unitCost: c.unitCost,
          },
        });
        await move(tx, actor, {
          productId: product.id,
          lotId: lot.id,
          from: "EXTERNAL",
          to: "WAREHOUSE",
          quantity: qty,
          kind: c.kind,
          sourceId: key,
          reason: c.reason,
          postingKey: key,
        });
      } else {
        const b = await stockBalance(tx, product.id);
        check(
          b.available.gte(qty),
          "Adjustment would consume reserved or unavailable stock",
        );
        await transferLots(tx, actor, {
          productId: product.id,
          from: "WAREHOUSE",
          to: ["DAMAGE", "WASTAGE", "MORTALITY"].includes(c.kind)
            ? "WASTE"
            : "EXTERNAL",
          quantity: qty,
          kind: c.kind,
          sourceId: key,
          reason: c.reason,
          key,
        });
      }
      return { id: key };
    }
    case "createTrip": {
      const driver = await tx.user.findUnique({ where: { id: c.driverId } });
      check(
        driver?.active && driver.role === "DRIVER",
        "Select an active driver",
        422,
      );
      return tx.trip.create({
        data: {
          vehicle: c.vehicle,
          driverId: c.driverId,
          plannedDate: c.plannedDate,
          reference: reference("TRIP"),
        },
      });
    }
    case "planDispatch": {
      const trip = await tx.trip.findUnique({
        where: { id: c.tripId },
        include: { driver: true },
      });
      check(trip && trip.driver.active, "Active assigned driver required", 422);
      check(trip.status !== "COMPLETED", "Create a new trip after completion");
      check(
        new Set(c.items.map((i) => i.orderItemId)).size === c.items.length,
        "Duplicate order item in dispatch",
        422,
      );
      for (const line of c.items) {
        const item = await tx.salesOrderItem.findUnique({
          where: { id: line.orderItemId },
          include: { product: true, order: true },
        });
        check(
          item &&
            !item.voided &&
            !["DRAFT", "CANCELLED", "DELIVERED"].includes(item.order.status),
          "Select confirmed outstanding demand",
          422,
        );
        checkedQuantity(item.product.unit, line.quantity);
        checkWeight(item.product.unit, D(line.quantity), line.measuredWeightKg);
      }
      return tx.dispatch.create({
        data: {
          tripId: trip.id,
          items: { create: c.items.map((i) => ({ ...i })) },
        },
        include: { items: true },
      });
    }
    case "confirmDispatch": {
      const dispatch = await tx.dispatch.findUnique({
        where: { id: c.id },
        include: {
          trip: { include: { driver: true } },
          items: {
            include: {
              item: {
                include: {
                  product: true,
                  order: { include: { customer: true } },
                },
              },
            },
          },
        },
      });
      check(dispatch, "Dispatch not found", 404);
      if (dispatch.status === "CONFIRMED") return dispatch;
      check(
        dispatch.status === "DRAFT",
        "Only a draft dispatch can be confirmed",
      );
      check(
        dispatch.trip.status !== "COMPLETED",
        "Create a new trip after completion",
      );
      check(dispatch.trip.driver.active, "Driver is inactive");
      const orderIds = new Set<string>();
      for (const load of dispatch.items) {
        const item = load.item;
        check(
          item.product.active &&
            item.order.customer.active &&
            !["DRAFT", "CANCELLED", "DELIVERED"].includes(item.order.status) &&
            !item.voided,
          "Order or product no longer eligible",
        );
        const p = await itemProgress(tx, item.id);
        check(
          load.quantity.lte(
            item.quantity.minus(p.delivered).minus(p.inTransit),
          ),
          "Load exceeds outstanding order demand",
        );
        const reservation = await tx.stockReservation.findUnique({
          where: { orderItemId: item.id },
        });
        check(
          reservation && reservation.quantity.gte(load.quantity),
          "Load exceeds order reservation. Reserve stock first.",
        );
        check(
          (await stockBalance(tx, item.productId)).WAREHOUSE.gte(load.quantity),
          "Insufficient warehouse stock",
        );
        await tx.stockReservation.update({
          where: { id: reservation.id },
          data: { quantity: { decrement: load.quantity } },
        });
        await transferLots(tx, actor, {
          productId: item.productId,
          from: "WAREHOUSE",
          to: "TRANSIT",
          quantity: load.quantity,
          kind: "DISPATCH",
          sourceId: dispatch.id,
          dispatchItemId: load.id,
          reason: "Confirmed loading",
          key: key + ":" + load.id,
        });
        orderIds.add(item.orderId);
      }
      await tx.dispatch.update({
        where: { id: dispatch.id },
        data: { status: "CONFIRMED", confirmedAt: new Date() },
      });
      for (const id of orderIds) {
        await refreshOrder(tx, id);
        await history(tx, actor, id, "DISPATCHED", dispatch.id);
        const o = await tx.salesOrder.findUniqueOrThrow({ where: { id } });
        await enqueueNotification(
          tx,
          "DELIVERY_NOTIFICATION",
          o.customerId,
          "Dispatch",
          dispatch.id + ":" + id,
          "DISPATCH:" + dispatch.id + ":" + id,
        );
      }
      await refreshTrip(tx, dispatch.tripId);
      return tx.dispatch.findUniqueOrThrow({
        where: { id: dispatch.id },
        include: { items: true },
      });
    }
    case "cancelDispatch": {
      const dispatch = await tx.dispatch.findUnique({ where: { id: c.id } });
      check(
        dispatch?.status === "DRAFT",
        "Only draft dispatch plans can be cancelled",
      );
      return tx.dispatch.update({
        where: { id: c.id },
        data: {
          status: "CANCELLED",
          cancellationReason: c.reason,
          cancelledBy: actor.id,
          cancelledAt: new Date(),
        },
      });
    }
    case "deliver": {
      const load = await tx.dispatchItem.findUnique({
        where: { id: c.dispatchItemId },
        include: {
          item: { include: { product: true } },
          dispatch: { include: { trip: true } },
          delivery: true,
        },
      });
      check(
        load && load.dispatch.status === "CONFIRMED",
        "Confirmed dispatch required",
        422,
      );
      check(
        actor.role === "OWNER" || load.dispatch.trip.driverId === actor.id,
        "This trip is assigned to another driver",
        403,
      );
      check(
        !load.delivery,
        "Delivery already recorded; use the original request ID to retry",
      );
      const delivered = checkedQuantity(
          load.item.product.unit,
          c.delivered,
          false,
        ),
        returned = checkedQuantity(load.item.product.unit, c.returned, false),
        lost = checkedQuantity(load.item.product.unit, c.lost, false),
        unresolved = checkedQuantity(
          load.item.product.unit,
          c.unresolved,
          false,
        );
      check(
        sum([delivered, returned, lost, unresolved]).eq(load.quantity),
        "Delivered + returned + lost + unresolved must equal loaded quantity",
        422,
      );
      checkWeight(load.item.product.unit, delivered, c.measuredWeightKg);
      if (delivered.gt(0))
        check(
          c.acknowledgement.length > 0,
          "Customer acknowledgement required",
          422,
        );
      if (returned.plus(lost).plus(unresolved).gt(0))
        check(
          c.reason.length > 0,
          "Reason required for undelivered quantities",
          422,
        );
      if (c.capturedAt)
        check(
          new Date(c.capturedAt).getTime() <= Date.now() + 300000,
          "Capture time is in the future",
          422,
        );
      const delivery = await tx.deliveryConfirmation.create({
        data: {
          dispatchItemId: load.id,
          delivered,
          returned,
          lost,
          unresolved,
          acknowledgement: c.acknowledgement,
          notes: c.notes,
          reason: c.reason,
          measuredWeightKg: c.measuredWeightKg,
          capturedAt: c.capturedAt,
          actorId: actor.id,
          requestId: key,
        },
      });
      for (const [kind, amount, to] of [
        ["DELIVERED", delivered, "DELIVERED"],
        ["RETURNED", returned, "RETURN_PENDING"],
      ] as const) {
        if (amount.gt(0)) {
          await transferLots(tx, actor, {
            productId: load.item.productId,
            from: "TRANSIT",
            to,
            quantity: amount,
            kind,
            sourceId: delivery.id,
            dispatchItemId: load.id,
            reason: c.reason,
            key: key + ":" + kind,
          });
          if (kind !== "DELIVERED")
            await tx.deliveryDiscrepancy.create({
              data: {
                deliveryId: delivery.id,
                kind,
                quantity: amount,
                reason: c.reason,
              },
            });
        }
      }
      if (lost.gt(0))
        await tx.deliveryDiscrepancy.create({
          data: {
            deliveryId: delivery.id,
            kind: "LOST",
            quantity: lost,
            reason: c.reason,
          },
        });
      if (unresolved.gt(0))
        await tx.deliveryDiscrepancy.create({
          data: {
            deliveryId: delivery.id,
            kind: "UNRESOLVED",
            quantity: unresolved,
            reason: c.reason,
          },
        });
      await refreshOrder(tx, load.item.orderId);
      await history(
        tx,
        actor,
        load.item.orderId,
        "DELIVERY_RECORDED",
        delivery.id,
      );
      await refreshTrip(tx, load.dispatch.tripId);
      const deliveredOrder = await tx.salesOrder.findUniqueOrThrow({
        where: { id: load.item.orderId },
      });
      await enqueueNotification(
        tx,
        "DELIVERY_NOTIFICATION",
        deliveredOrder.customerId,
        "Delivery",
        delivery.id,
        "DELIVERY:" + delivery.id,
      );
      return delivery;
    }
    case "receiveReturn":
    case "resolveShortage": {
      const discrepancy = await tx.deliveryDiscrepancy.findUnique({
        where: { id: c.discrepancyId },
        include: {
          delivery: { include: { dispatchItem: { include: { item: true } } } },
        },
      });
      check(discrepancy, "Discrepancy not found", 404);
      check(!discrepancy.resolvedAt, "Discrepancy already resolved");
      const load = discrepancy.delivery.dispatchItem;
      if (c.type === "receiveReturn") {
        check(
          discrepancy.kind === "RETURNED",
          "Only a reported return may be received",
        );
        await transferLots(tx, actor, {
          productId: load.item.productId,
          from: "RETURN_PENDING",
          to: c.outcome === "DAMAGED" ? "WASTE" : "WAREHOUSE",
          quantity: discrepancy.quantity,
          kind: c.outcome === "DAMAGED" ? "RETURN_REJECTED" : "RETURN_RECEIPT",
          sourceId: discrepancy.id,
          dispatchItemId: load.id,
          reason: c.reason,
          key,
        });
      } else {
        check(
          ["UNRESOLVED", "LOST"].includes(discrepancy.kind),
          "Only unresolved shortages may be classified",
        );
        await transferLots(tx, actor, {
          productId: load.item.productId,
          from: "TRANSIT",
          to: c.outcome === "RETURNED" ? "RETURN_PENDING" : "WASTE",
          quantity: discrepancy.quantity,
          kind: "SHORTAGE_" + c.outcome,
          sourceId: discrepancy.id,
          dispatchItemId: load.id,
          reason: c.reason,
          key,
        });
        if (c.outcome === "RETURNED")
          await tx.deliveryDiscrepancy.create({
            data: {
              deliveryId: discrepancy.deliveryId,
              kind: "RETURNED",
              quantity: discrepancy.quantity,
              reason: c.reason,
            },
          });
      }
      await tx.deliveryDiscrepancy.update({
        where: { id: discrepancy.id },
        data: {
          resolvedAt: new Date(),
          resolution: c.reason,
          resolvedBy: actor.id,
        },
      });
      await refreshOrder(tx, load.item.orderId);
      await history(tx, actor, load.item.orderId, c.type, c.reason);
      return { id: discrepancy.id };
    }
  }
}
export { lineValue, businessDate };
