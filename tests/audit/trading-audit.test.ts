import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { executeTrading, stockBalance } from "../../src/lib/trading/service";
import { readTrading } from "../../src/lib/trading/queries";
import { businessDate } from "../../src/lib/trading/math";
import type { Command } from "../../src/lib/trading/validation";

type Result = {
  id: string;
  version: number;
  items: { id: string }[];
  addresses: { id: string }[];
};
let owner: string, driver: string;
const run = async (command: Command, actor = owner, requestId = randomUUID()) =>
  (await executeTrading(actor, { requestId, command })) as unknown as Result;
beforeAll(async () => {
  if (
    process.env.ALLOW_DEMO_SEED !== "true" ||
    process.env.NODE_ENV === "production"
  )
    throw Error("Audit requires a disposable seeded development database");
  owner = (
    await db.user.findUniqueOrThrow({
      where: { email: "owner@skchicken.local" },
    })
  ).id;
  driver = (
    await db.user.findUniqueOrThrow({
      where: { email: "driver@skchicken.local" },
    })
  ).id;
});
afterAll(async () => db.$disconnect());
async function fixture(unit: "PIECE" | "KG" = "PIECE") {
  const suffix = randomUUID().slice(0, 8);
  const product = await run({
    type: "saveProduct",
    code: "AUD-P-" + suffix,
    name: "Audit chicken " + suffix,
    unit,
    description: "Independent audit",
    sellingRate: "12.35",
    purchaseRate: "5.00",
    active: true,
    reason: "Audit fixture",
  });
  const customer = await run({
    type: "saveCustomer",
    code: "AUD-C-" + suffix,
    name: "Audit customer " + suffix,
    contact: "Audit contact",
    mobile: "9876543210",
    billingAddress: "Audit billing",
    addresses: [{ label: "Kitchen", address: "Audit kitchen" }],
  });
  const supplier = await run({
    type: "saveSupplier",
    code: "AUD-S-" + suffix,
    name: "Audit supplier " + suffix,
    contact: "Audit farm",
    mobile: "9876543211",
    address: "Audit farm",
    paymentTermsDays: 7,
    active: true,
    products: [{ productId: product.id, purchaseRate: "5.00" }],
  });
  const purchase = (quantity: string, rate = "5.00") =>
    run({
      type: "savePurchase",
      supplierId: supplier.id,
      supplierReference: randomUUID(),
      purchaseDate: businessDate(),
      notes: "",
      reason: "Audit",
      items: [{ productId: product.id, quantity, rate }],
    });
  const receipt = (purchaseItemId: string, quantity: string) =>
    run({
      type: "postReceipt",
      purchaseItemId,
      quantity,
      expectedQuantity: quantity,
      lotReference: randomUUID(),
      reason: "",
    });
  const receive = async (quantity: string, rate = "5.00") => {
    const p = await purchase(quantity, rate);
    await receipt(p.items[0].id, quantity);
    return p;
  };
  const order = async (quantity: string) => {
    const o = await run({
      type: "saveOrder",
      customerId: customer.id,
      addressId: customer.addresses[0].id,
      deliveryDate: businessDate(),
      notes: "",
      reason: "Audit",
      items: [{ productId: product.id, quantity }],
    });
    await run({ type: "confirmOrder", id: o.id, version: o.version });
    return o;
  };
  const trip = () =>
    run({
      type: "createTrip",
      driverId: driver,
      vehicle: "AUD-" + suffix,
      plannedDate: businessDate(),
    });
  const plan = (tripId: string, orderItemId: string, quantity: string) =>
    run({ type: "planDispatch", tripId, items: [{ orderItemId, quantity }] });
  const load = async (quantity: string) => {
    const o = await order(quantity);
    const t = await trip();
    const d = await plan(t.id, o.items[0].id, quantity);
    await run({ type: "confirmDispatch", id: d.id });
    return { order: o, trip: t, dispatch: d, loadId: d.items[0].id };
  };
  return {
    product,
    customer,
    supplier,
    purchase,
    receipt,
    receive,
    order,
    trip,
    plan,
    load,
  };
}
const outcome = (
  dispatchItemId: string,
  delivered: string,
  returned = "0",
  lost = "0",
  unresolved = "0",
): Extract<Command, { type: "deliver" }> => ({
  type: "deliver",
  dispatchItemId,
  delivered,
  returned,
  lost,
  unresolved,
  acknowledgement: "Audit recipient",
  reason: "Audit actual outcome",
  notes: "",
});

it("AUD-01 driver-reported loss remains open until Owner verification", async () => {
  const f = await fixture();
  await f.receive("10");
  const l = await f.load("10");
  const d = await run(outcome(l.loadId, "0", "0", "10"), driver);
  const discrepancy = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: d.id, kind: "LOST" },
  });
  expect(
    discrepancy.resolvedAt,
    "Driver must report loss, not approve their own custody shortage",
  ).toBeNull();
});
it("AUD-02 a pre-existing draft cannot reopen a completed trip", async () => {
  const f = await fixture();
  await f.receive("20");
  const a = await f.order("10"),
    b = await f.order("10"),
    t = await f.trip();
  const first = await f.plan(t.id, a.items[0].id, "10"),
    second = await f.plan(t.id, b.items[0].id, "10");
  await run({ type: "confirmDispatch", id: first.id });
  await run(outcome(first.items[0].id, "10"), driver);
  expect(
    (await db.trip.findUniqueOrThrow({ where: { id: t.id } })).status,
  ).toBe("COMPLETED");
  await expect(
    run({ type: "confirmDispatch", id: second.id }),
  ).rejects.toThrow();
});
it("AUD-03 kg delivery rejects conflicting actual measured weight", async () => {
  const f = await fixture("KG");
  await f.receive("10");
  const l = await f.load("10");
  await expect(
    run({ ...outcome(l.loadId, "10"), measuredWeightKg: "9" }, driver),
  ).rejects.toThrow();
});
it("AUD-04 product deactivation protects an unreceived purchase", async () => {
  const f = await fixture();
  await f.purchase("10");
  await expect(
    run({
      type: "saveProduct",
      id: f.product.id,
      version: f.product.version,
      code: (
        await db.product.findUniqueOrThrow({ where: { id: f.product.id } })
      ).code,
      name: "Audit inactive",
      description: "",
      unit: "PIECE",
      sellingRate: "12.35",
      purchaseRate: "5.00",
      active: false,
      reason: "Attempt deactivation with open procurement",
    }),
  ).rejects.toThrow();
});
it("AUD-05 partial receipt costs reconcile to inventory value before stock leaves", async () => {
  const f = await fixture("KG");
  const p = await f.purchase("0.002", "5.00");
  await f.receipt(p.items[0].id, "0.001");
  await f.receipt(p.items[0].id, "0.001");
  const purchases = (await readTrading(owner, "purchases", {
    id: p.id,
  })) as unknown as { receivedCost: string }[];
  const stock = (await readTrading(owner, "stock", {
    id: f.product.id,
  })) as unknown as { warehouseCost: string }[];
  expect(
    purchases[0].receivedCost,
    "No movement or loss exists to explain a cost difference",
  ).toBe(stock[0].warehouseCost);
});
it("AUD-06 draft dispatch cancellation retains the mandatory reason", async () => {
  const f = await fixture();
  await f.receive("10");
  const o = await f.order("10"),
    t = await f.trip();
  const d = await f.plan(t.id, o.items[0].id, "10");
  const reason = "AUD-CANCEL-" + randomUUID(),
    key = randomUUID();
  await run({ type: "cancelDispatch", id: d.id, reason }, owner, key);
  const persisted = {
    dispatch: await db.dispatch.findUnique({ where: { id: d.id } }),
    audit: await db.auditLog.findUnique({ where: { requestId: key } }),
    operation: await db.tradingOperation.findUnique({
      where: { requestId: key },
    }),
    history: await db.orderHistory.findMany({ where: { orderId: o.id } }),
  };
  expect(
    JSON.stringify(persisted),
    "A payload hash cannot recover the cancellation reason",
  ).toContain(reason);
});
it("AUD-07 database rejects a stock movement whose lot belongs to another product", async () => {
  const a = await fixture(),
    b = await fixture();
  await a.receive("10");
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: a.product.id },
  });
  let accepted = false;
  await db
    .$transaction(async (tx) => {
      await tx.stockMovement.create({
        data: {
          productId: b.product.id,
          lotId: lot.id,
          from: "EXTERNAL",
          to: "WAREHOUSE",
          quantity: "1",
          kind: "AUDIT_PROBE",
          sourceId: randomUUID(),
          reason: "Rollback-only audit",
          actorId: owner,
          postingKey: randomUUID(),
        },
      });
      accepted = true;
      throw Error("AUDIT_ROLLBACK");
    })
    .catch((e) => {
      if (!(e instanceof Error)) throw e;
    });
  expect(
    accepted,
    "Cross-product lot references must be rejected by the database",
  ).toBe(false);
});
it("AUD-08 source lot unit cost cannot silently mutate after receipt", async () => {
  const f = await fixture();
  await f.receive("10");
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: f.product.id },
  });
  let accepted = false;
  await db
    .$transaction(async (tx) => {
      await tx.stockLot.update({
        where: { id: lot.id },
        data: { unitCost: "99.00" },
      });
      accepted = true;
      throw Error("AUDIT_ROLLBACK");
    })
    .catch((e) => {
      if (!(e instanceof Error)) throw e;
    });
  expect(
    accepted,
    "Changing an existing cost basis requires a correction history",
  ).toBe(false);
  expect(
    (
      await db.stockLot.findUniqueOrThrow({ where: { id: lot.id } })
    ).unitCost.toFixed(2),
  ).toBe("5.00");
});
it("AUD-09 rate search excludes nonmatching customers/products", async () => {
  const f = await fixture();
  await run({
    type: "setCustomerRate",
    customerId: f.customer.id,
    productId: f.product.id,
    rate: "11.00",
    validFrom: businessDate(),
    reason: "Audit",
  });
  const result = (await readTrading(owner, "rates", {
    id: f.product.id,
    q: "NoMatch-" + randomUUID(),
  })) as unknown as { rates: unknown[] };
  expect(result.rates).toHaveLength(0);
});
it("AUD-10 concurrent duplicate delivery has exactly one outcome and stable retry", async () => {
  const f = await fixture();
  await f.receive("10");
  const l = await f.load("10"),
    key = randomUUID(),
    command = outcome(l.loadId, "8", "2");
  const results = await Promise.all([
    run(command, driver, key),
    run(command, driver, key),
  ]);
  expect(results[0].id).toBe(results[1].id);
  await expect(run(outcome(l.loadId, "9", "1"), driver, key)).rejects.toThrow(
    "Idempotency",
  );
  expect(
    await db.deliveryConfirmation.count({
      where: { dispatchItemId: l.loadId },
    }),
  ).toBe(1);
  const discrepancy = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: results[0].id, kind: "RETURNED" },
  });
  const returnKey = randomUUID();
  await run(
    {
      type: "receiveReturn",
      discrepancyId: discrepancy.id,
      outcome: "SALEABLE",
      reason: "Verified 2",
    },
    owner,
    returnKey,
  );
  await run(
    {
      type: "receiveReturn",
      discrepancyId: discrepancy.id,
      outcome: "SALEABLE",
      reason: "Verified 2",
    },
    owner,
    returnKey,
  );
  await expect(
    run({
      type: "receiveReturn",
      discrepancyId: discrepancy.id,
      outcome: "SALEABLE",
      reason: "Try twice",
    }),
  ).rejects.toThrow("resolved");
  const balance = await stockBalance(db, f.product.id);
  expect(balance.WAREHOUSE.toFixed(0)).toBe("2");
  expect(balance.DELIVERED.toFixed(0)).toBe("8");
});
it("AUD-11 FIFO costs and returned lot cost remain traceable", async () => {
  const f = await fixture();
  await f.receive("10", "5.00");
  await f.receive("10", "7.00");
  const l = await f.load("12");
  const d = await run(outcome(l.loadId, "10", "2"), driver);
  const discrepancy = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: d.id, kind: "RETURNED" },
  });
  await run({
    type: "receiveReturn",
    discrepancyId: discrepancy.id,
    outcome: "SALEABLE",
    reason: "Verified",
  });
  const stock = (await readTrading(owner, "stock", {
    id: f.product.id,
  })) as unknown as { warehouseCost: string; warehouse: string }[];
  expect(stock[0]).toMatchObject({
    warehouse: "10.000",
    warehouseCost: "70.00",
  });
});
it("AUD-12 multiple lots cannot evade quantity conservation or immutable outcomes", async () => {
  const f = await fixture();
  await f.receive("5");
  await f.receive("5");
  const l = await f.load("10");
  await expect(run(outcome(l.loadId, "11"), driver)).rejects.toThrow(
    "must equal",
  );
  const d = await run(outcome(l.loadId, "10"), driver);
  await expect(
    db.deliveryConfirmation.update({
      where: { id: d.id },
      data: { delivered: "9" },
    }),
  ).rejects.toThrow();
  await expect(
    db.stockMovement.deleteMany({ where: { dispatchItemId: l.loadId } }),
  ).rejects.toThrow();
});

it("REM-01 driver cannot approve loss; Owner approval posts exactly once", async () => {
  const f = await fixture();
  await f.receive("10");
  const l = await f.load("10");
  const d = await run(outcome(l.loadId, "8", "0", "2"), driver);
  const x = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: d.id, kind: "LOST" },
  });
  let b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.TRANSIT.toFixed(3)).toBe("2.000");
  expect(b.WASTE.toFixed(3)).toBe("0.000");
  const command: Command = {
    type: "resolveShortage",
    discrepancyId: x.id,
    outcome: "LOST",
    reason: "Owner verified missing pieces",
  };
  await expect(run(command, driver)).rejects.toThrow("Forbidden");
  await expect(
    db.deliveryDiscrepancy.update({
      where: { id: x.id },
      data: { resolvedAt: new Date(), resolvedBy: driver },
    }),
  ).rejects.toThrow();
  const key = randomUUID();
  await Promise.all([run(command, owner, key), run(command, owner, key)]);
  await expect(run(command)).rejects.toThrow("already resolved");
  b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.TRANSIT.toFixed(3)).toBe("0.000");
  expect(b.WASTE.toFixed(3)).toBe("2.000");
  const approved = await db.deliveryDiscrepancy.findUniqueOrThrow({
    where: { id: x.id },
  });
  expect(approved.resolvedBy).toBe(owner);
  expect(approved.resolvedAt).not.toBeNull();
  expect(await db.stockMovement.count({ where: { sourceId: x.id } })).toBe(1);
});
it("REM-02 conflicting KG receipt and load measurements are rejected", async () => {
  const f = await fixture("KG");
  const p = await f.purchase("2");
  await expect(
    run({
      type: "postReceipt",
      purchaseItemId: p.items[0].id,
      quantity: "2",
      expectedQuantity: "2",
      measuredWeightKg: "1.9",
      lotReference: randomUUID(),
      reason: "scale",
    }),
  ).rejects.toThrow("measured weight");
  expect(
    await db.goodsReceipt.count({ where: { purchaseItemId: p.items[0].id } }),
  ).toBe(0);
  await f.receipt(p.items[0].id, "2");
  const o = await f.order("2");
  const t = await f.trip();
  await expect(
    run({
      type: "planDispatch",
      tripId: t.id,
      items: [
        { orderItemId: o.items[0].id, quantity: "2", measuredWeightKg: "1.9" },
      ],
    }),
  ).rejects.toThrow("measured weight");
  await expect(
    db.dispatchItem.create({
      data: {
        dispatchId: (await f.plan(t.id, o.items[0].id, "2")).id,
        orderItemId: o.items[0].id,
        quantity: "1.5",
        measuredWeightKg: "1.4",
      },
    }),
  ).rejects.toThrow();
});
it("REM-03 receipt paise residual survives dispatch, delivery and return", async () => {
  const f = await fixture("KG");
  const p = await f.purchase("0.003", "5.00");
  for (let i = 0; i < 3; i++) await f.receipt(p.items[0].id, "0.001");
  const receipts = await db.goodsReceipt.findMany({
    where: { purchaseItemId: p.items[0].id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  expect(receipts.map((r) => r.allocatedCost.toFixed(2))).toEqual([
    "0.01",
    "0.00",
    "0.01",
  ]);
  const l = await f.load("0.003");
  const d = await run(outcome(l.loadId, "0.001", "0.001", "0.001"), driver);
  const issues = await db.deliveryDiscrepancy.findMany({
    where: { deliveryId: d.id },
  });
  await run({
    type: "receiveReturn",
    discrepancyId: issues.find((x) => x.kind === "RETURNED")!.id,
    outcome: "SALEABLE",
    reason: "Physical return checked",
  });
  await run({
    type: "resolveShortage",
    discrepancyId: issues.find((x) => x.kind === "LOST")!.id,
    outcome: "LOST",
    reason: "Owner verified scale loss",
  });
  const moves = await db.stockMovement.findMany({
    where: { productId: f.product.id },
  });
  const buckets = new Map<string, number>();
  for (const m of moves) {
    const cents = Number(m.costAmount.times(100));
    buckets.set(m.from, (buckets.get(m.from) ?? 0) - cents);
    buckets.set(m.to, (buckets.get(m.to) ?? 0) + cents);
  }
  expect(buckets.get("EXTERNAL")).toBe(-2);
  expect([...buckets.values()].reduce((a, b) => a + b, 0)).toBe(0);
  expect(buckets.get("TRANSIT")).toBe(0);
  expect(buckets.get("RETURN_PENDING")).toBe(0);
  expect(buckets.get("WAREHOUSE")).toBe(0);
  expect(buckets.get("DELIVERED")).toBe(1);
  expect(buckets.get("WASTE")).toBe(1);
  const b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WAREHOUSE.toFixed(3)).toBe("0.001");
  expect(b.DELIVERED.toFixed(3)).toBe("0.001");
  expect(b.WASTE.toFixed(3)).toBe("0.001");
});
it("REM-04 runtime cannot bypass guards with admin, DDL, truncate or cost privileges", async () => {
  const roles = await db.$queryRaw<
    {
      rolsuper: boolean;
      rolcreatedb: boolean;
      rolcreaterole: boolean;
      rolbypassrls: boolean;
    }[]
  >`SELECT rolsuper,rolcreatedb,rolcreaterole,rolbypassrls FROM pg_roles WHERE rolname=current_user`;
  expect(roles).toEqual([
    {
      rolsuper: false,
      rolcreatedb: false,
      rolcreaterole: false,
      rolbypassrls: false,
    },
  ]);
  const permissions = await db.$queryRaw<
    { schema_create: boolean; stock_truncate: boolean; cost_update: boolean }[]
  >`SELECT has_schema_privilege(current_user,'public','CREATE') AS schema_create, has_table_privilege(current_user,'"StockMovement"','TRUNCATE') AS stock_truncate,has_column_privilege(current_user,'"StockLot"','unitCost','UPDATE') AS cost_update`;
  expect(permissions).toEqual([
    { schema_create: false, stock_truncate: false, cost_update: false },
  ]);
  await expect(
    db.$transaction(
      (tx) => tx.$executeRaw`CREATE TABLE audit_forbidden_table(id text)`,
    ),
  ).rejects.toThrow();
  await expect(
    db.$transaction((tx) => tx.$executeRaw`TRUNCATE "TradingLock"`),
  ).rejects.toThrow();
});
it("REM-05 movement and delivery searches filter by transaction reference", async () => {
  const f = await fixture();
  await f.receive("2");
  const l = await f.load("2");
  await run(outcome(l.loadId, "2"), driver);
  expect(
    await readTrading(owner, "movements", {
      id: f.product.id,
      q: "NO_SUCH_RECORD_" + randomUUID(),
    }),
  ).toEqual([]);
  expect(
    await readTrading(owner, "deliveries", {
      q: "NO_SUCH_RECORD_" + randomUUID(),
    }),
  ).toEqual([]);
  const order = await db.salesOrder.findUniqueOrThrow({
    where: { id: l.order.id },
  });
  const matches = (await readTrading(owner, "deliveries", {
    q: order.reference,
  })) as unknown[];
  expect(matches).toHaveLength(1);
});
it("REM-06 cancellation evidence retains actor/time and posted source lines cannot change", async () => {
  const f = await fixture();
  const p = await f.receive("10");
  const o = await f.order("10");
  const t = await f.trip();
  const d = await f.plan(t.id, o.items[0].id, "10");
  const reason = "Cancel with verified actor";
  await run({ type: "cancelDispatch", id: d.id, reason });
  const saved = await db.dispatch.findUniqueOrThrow({ where: { id: d.id } });
  expect(saved.cancellationReason).toBe(reason);
  expect(saved.cancelledBy).toBe(owner);
  expect(saved.cancelledAt).not.toBeNull();
  await expect(
    db.purchaseItem.update({
      where: { id: p.items[0].id },
      data: { rate: "999" },
    }),
  ).rejects.toThrow("immutable");
  const d2 = await f.plan(t.id, o.items[0].id, "10");
  await run({ type: "confirmDispatch", id: d2.id });
  await expect(
    db.salesOrderItem.update({
      where: { id: o.items[0].id },
      data: { rate: "999" },
    }),
  ).rejects.toThrow("immutable");
  await expect(
    db.dispatchItem.update({
      where: { id: d2.items[0].id },
      data: { quantity: "9" },
    }),
  ).rejects.toThrow("immutable");
  const other = await fixture();
  await expect(
    db.stockReservation.update({
      where: { orderItemId: o.items[0].id },
      data: { productId: other.product.id },
    }),
  ).rejects.toThrow("mismatch");
});
it("REM-07 catalog includes more than 1000 active products without truncation", async () => {
  const prefix = "CAT-" + randomUUID().slice(0, 8) + "-";
  await db.product.createMany({
    data: Array.from({ length: 1001 }, (_, i) => ({
      code: prefix + i,
      name: prefix + i,
      unit: "PIECE" as const,
      sellingRate: "1",
      purchaseRate: "1",
    })),
  });
  try {
    const catalog = (await readTrading(owner, "catalog")) as unknown as {
      products: { code: string }[];
    };
    expect(
      catalog.products.filter((p) => p.code.startsWith(prefix)),
    ).toHaveLength(1001);
  } finally {
    await db.product.updateMany({
      where: { code: { startsWith: prefix } },
      data: { active: false },
    });
  }
});
it("REM-08 all KG database guards reject conflicting secondary measurements", async () => {
  const f = await fixture("KG");
  const p = await f.purchase("2");
  await expect(
    db.goodsReceipt.create({
      data: {
        purchaseId: p.id,
        purchaseItemId: p.items[0].id,
        quantity: "2",
        expectedQuantity: "2",
        measuredWeightKg: "1.9",
        actorId: owner,
        requestId: randomUUID(),
      },
    }),
  ).rejects.toThrow("Conflicting KG");
  await f.receipt(p.items[0].id, "2");
  const o = await f.order("2");
  const t = await f.trip();
  const empty = await db.dispatch.create({ data: { tripId: t.id } });
  await expect(
    db.dispatchItem.create({
      data: {
        dispatchId: empty.id,
        orderItemId: o.items[0].id,
        quantity: "2",
        measuredWeightKg: "1.9",
      },
    }),
  ).rejects.toThrow("Conflicting KG");
  const d = await run({
    type: "planDispatch",
    tripId: t.id,
    items: [
      { orderItemId: o.items[0].id, quantity: "2", measuredWeightKg: "2" },
    ],
  });
  await run({ type: "confirmDispatch", id: d.id });
  await expect(
    db.deliveryConfirmation.create({
      data: {
        dispatchItemId: d.items[0].id,
        delivered: "2",
        returned: "0",
        lost: "0",
        unresolved: "0",
        measuredWeightKg: "1.9",
        acknowledgement: "Recipient",
        notes: "",
        reason: "",
        actorId: driver,
        requestId: randomUUID(),
      },
    }),
  ).rejects.toThrow("Conflicting KG");
  await run({ ...outcome(d.items[0].id, "2"), measuredWeightKg: "2" }, driver);
  const b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.DELIVERED.toFixed(3)).toBe("2.000");
  expect(b.TRANSIT.toFixed(3)).toBe("0.000");
});
it("REM-09 direct database reservations and movements cannot consume reserved stock", async () => {
  const f = await fixture();
  await f.receive("10");
  const o = await f.order("10");
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: f.product.id },
  });
  await expect(
    db.stockMovement.create({
      data: {
        productId: f.product.id,
        lotId: lot.id,
        from: "WAREHOUSE",
        to: "EXTERNAL",
        quantity: "1",
        kind: "AUDIT",
        sourceId: randomUUID(),
        reason: "Rollback expected",
        actorId: owner,
        postingKey: randomUUID(),
      },
    }),
  ).rejects.toThrow("reserved stock");
  await expect(
    db.stockReservation.update({
      where: { orderItemId: o.items[0].id },
      data: { quantity: "11" },
    }),
  ).rejects.toThrow("available warehouse stock");
  const b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WAREHOUSE.toFixed(0)).toBe("10");
  expect(b.reserved.toFixed(0)).toBe("10");
});
