import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { writeFile, mkdir } from "node:fs/promises";
import { db } from "../../src/lib/db";
import {
  executeTrading,
  stockBalance,
  commandRoles,
  mayRead,
} from "../../src/lib/trading/service";
import { readTrading } from "../../src/lib/trading/queries";
import { businessDate, lineValue } from "../../src/lib/trading/math";
import type { Command } from "../../src/lib/trading/validation";
type Result = {
  id: string;
  version: number;
  items: { id: string; quantity: string; rate: string }[];
  addresses: { id: string }[];
};
let owner: string, sales: string, driver: string, accountant: string;
const evidence: Record<string, unknown> = {};
const run = async (command: Command, actor = owner, requestId = randomUUID()) =>
  (await executeTrading(actor, { requestId, command })) as unknown as Result;
async function fixture(unit: "PIECE" | "KG" = "PIECE") {
  const suffix = randomUUID().slice(0, 8);
  const product = await run({
    type: "saveProduct",
    code: "T2-" + suffix,
    name: "Test chicken " + suffix,
    description: "Automated Phase 2 fixture",
    category: "Test",
    unit,
    sellingRate: "12.35",
    purchaseRate: "8.10",
    active: true,
    reason: "Test fixture",
  });
  const customer = await run({
    type: "saveCustomer",
    code: "C2-" + suffix,
    name: "Test customer " + suffix,
    contact: "Test Contact",
    mobile: "9876543210",
    billingAddress: "Test billing address",
    creditLimit: "10000.00",
    paymentTermsDays: 7,
    active: true,
    addresses: [
      { label: "Shop", address: "Test shop delivery address" },
      { label: "Kitchen", address: "Test kitchen address" },
    ],
  });
  const supplier = await run({
    type: "saveSupplier",
    code: "S2-" + suffix,
    name: "Test supplier " + suffix,
    contact: "Supplier Contact",
    mobile: "9876543211",
    address: "Test farm",
    paymentTermsDays: 14,
    active: true,
    products: [{ productId: product.id, purchaseRate: "8.10" }],
  });
  const order = async (q = "500", actor = owner) =>
    run(
      {
        type: "saveOrder",
        customerId: customer.id,
        addressId: customer.addresses[0].id,
        deliveryDate: businessDate(),
        notes: "Test booking",
        reason: "New booking",
        items: [{ productId: product.id, quantity: q }],
      },
      actor,
    );
  const receive = async (q = "1000") => {
    const purchase = await run({
      type: "savePurchase",
      supplierId: supplier.id,
      supplierReference: "INV-" + randomUUID(),
      purchaseDate: businessDate(),
      notes: "Test",
      reason: "Purchase booking",
      items: [{ productId: product.id, quantity: q, rate: "8.10" }],
    });
    return {
      purchase,
      receipt: await run({
        type: "postReceipt",
        purchaseItemId: purchase.items[0].id,
        quantity: q,
        expectedQuantity: q,
        lotReference: "LOT-" + randomUUID(),
        reason: "",
      }),
    };
  };
  const balance = () => stockBalance(db, product.id);
  return { product, customer, supplier, order, receive, balance };
}
async function dispatch(orderId: string, driverId = driver, q = "500") {
  const order = await db.salesOrder.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: { where: { voided: false } } },
  });
  const trip = await run({
    type: "createTrip",
    vehicle: "TEST KA01AB1234",
    driverId,
    plannedDate: businessDate(),
  });
  const plan = await run({
    type: "planDispatch",
    tripId: trip.id,
    items: [{ orderItemId: order.items[0].id, quantity: q }],
  });
  await run({ type: "confirmDispatch", id: plan.id });
  return { trip, plan };
}
beforeAll(async () => {
  if (process.env.ALLOW_DEMO_SEED !== "true")
    throw Error(
      "Trading integration tests require a disposable development database",
    );
  for (const role of ["owner", "sales", "driver", "accountant"]) {
    const u = await db.user.findUniqueOrThrow({
      where: { email: role + "@skchicken.local" },
    });
    if (role === "owner") owner = u.id;
    else if (role === "sales") sales = u.id;
    else if (role === "driver") driver = u.id;
    else accountant = u.id;
  }
});
afterAll(async () => {
  await mkdir("test-results", { recursive: true });
  await writeFile(
    "test-results/phase2-integration-evidence.json",
    JSON.stringify(
      {
        executedAt: new Date().toISOString(),
        engine: (await db.$queryRaw<{ version: string }[]>`SELECT version()`)[0]
          .version,
        scenarios: evidence,
      },
      null,
      2,
    ),
  );
  await db.$disconnect();
});
describe("Phase 2 critical trading acceptance", () => {
  it("UAT01 masters, customer terms, supplier products and controlled deactivation", async () => {
    const f = await fixture();
    expect(f.customer.addresses).toHaveLength(2);
    expect(
      await db.supplierProduct.count({
        where: { supplierId: f.supplier.id, productId: f.product.id },
      }),
    ).toBe(1);
    const old = await db.customer.findUniqueOrThrow({
      where: { id: f.customer.id },
    });
    const edit = {
      type: "saveCustomer" as const,
      id: old.id,
      version: old.version,
      code: old.code,
      name: old.name,
      contact: "Updated Contact",
      mobile: old.mobile,
      billingAddress: old.billingAddress,
      addresses: [
        {
          id: f.customer.addresses[0].id,
          label: "Shop",
          address: "Updated delivery address",
        },
      ],
    };
    await expect(
      run({ ...edit, creditLimit: "20000.00" }, sales),
    ).rejects.toThrow("Only owner");
    await run(edit, sales);
    expect(
      (await db.customer.findUniqueOrThrow({ where: { id: old.id } })).contact,
    ).toBe("Updated Contact");
    await expect(run(edit, sales)).rejects.toThrow("changed");
    const active = await db.customer.findUniqueOrThrow({
      where: { id: old.id },
    });
    await f.order("5");
    await expect(
      run({ ...edit, version: active.version, active: false }),
    ).rejects.toThrow("open orders");
    evidence.UAT01 = {
      customer: f.customer.id,
      supplier: f.supplier.id,
      result: "Passed",
    };
  });
  it("UAT02 piece booking, rate locking, owner amendment history and invalid states", async () => {
    const f = await fixture();
    await f.receive();
    await run({
      type: "setCustomerRate",
      customerId: f.customer.id,
      productId: f.product.id,
      rate: "11.25",
      validFrom: businessDate(),
      reason: "Customer contract",
    });
    const order = await f.order();
    expect((await f.balance()).WAREHOUSE.toFixed(0)).toBe("1000");
    expect((await f.balance()).reserved.toFixed(0)).toBe("0");
    const confirmed = await run(
      { type: "confirmOrder", id: order.id, version: order.version },
      sales,
    );
    expect((await f.balance()).available.toFixed(0)).toBe("500");
    const product = await db.product.findUniqueOrThrow({
      where: { id: f.product.id },
    });
    await run({
      type: "saveProduct",
      id: product.id,
      version: product.version,
      code: product.code,
      name: product.name,
      description: product.description,
      unit: product.unit,
      sellingRate: "99.00",
      purchaseRate: "8.10",
      active: true,
      reason: "Market revision",
    });
    expect(
      (
        await db.salesOrderItem.findUniqueOrThrow({
          where: { id: order.items[0].id },
        })
      ).rate.toFixed(2),
    ).toBe("11.25");
    const amendment = {
      type: "saveOrder" as const,
      id: order.id,
      version: confirmed.version,
      customerId: f.customer.id,
      addressId: f.customer.addresses[0].id,
      deliveryDate: businessDate(),
      notes: "Amended",
      reason: "Approved quantity and rate correction",
      items: [{ productId: f.product.id, quantity: "450", rate: "10.50" }],
    };
    await expect(run(amendment, sales)).rejects.toThrow("Owner approval");
    const revised = await run(amendment);
    expect(await db.orderHistory.count({ where: { orderId: order.id } })).toBe(
      3,
    );
    expect((await f.balance()).reserved.toFixed(0)).toBe("450");
    await expect(
      run({ type: "confirmOrder", id: order.id, version: revised.version }),
    ).rejects.toThrow("Only a draft");
    await run({
      type: "cancelOrder",
      id: order.id,
      version: revised.version,
      reason: "Customer cancelled",
    });
    expect((await f.balance()).reserved.toFixed(0)).toBe("0");
    evidence.UAT02 = {
      order: order.id,
      lockedOriginalRate: "11.25",
      amendedRate: "10.50",
      result: "Passed",
    };
  });
  it("UAT03 measured kg, precision, rounding and immutable product units", async () => {
    const f = await fixture("KG");
    await f.receive("10.125");
    const order = await f.order("1.125");
    expect(order.items[0].quantity).toBe("1.125");
    expect(lineValue("1.125", "12.35").toFixed(2)).toBe("13.89");
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    const { plan } = await dispatch(order.id, driver, "1.125");
    await run(
      {
        type: "deliver",
        dispatchItemId: plan.items[0].id,
        delivered: "1.100",
        returned: "0.025",
        lost: "0",
        unresolved: "0",
        acknowledgement: "Kitchen manager",
        notes: "Measured on scale",
        reason: "Measured shortage",
      },
      driver,
    );
    expect((await f.balance()).DELIVERED.toFixed(3)).toBe("1.100");
    const p = await db.product.findUniqueOrThrow({
      where: { id: f.product.id },
    });
    await expect(
      run({
        type: "saveProduct",
        id: p.id,
        version: p.version,
        code: p.code,
        name: p.name,
        description: p.description,
        unit: "PIECE",
        sellingRate: "12.35",
        purchaseRate: "8.10",
        active: true,
        reason: "Invalid conversion",
      }),
    ).rejects.toThrow("immutable");
    const piece = await fixture();
    await expect(piece.order("1.125")).rejects.toThrow("whole numbers");
    evidence.UAT03 = {
      order: order.id,
      unit: "KG",
      delivered: "1.100",
      result: "Passed",
    };
  });
  it("UAT04 only actual partial receipts increase stock, duplicate protection and purchase history", async () => {
    const f = await fixture();
    const po = await run({
      type: "savePurchase",
      supplierId: f.supplier.id,
      supplierReference: randomUUID(),
      purchaseDate: businessDate(),
      notes: "",
      reason: "Initial purchase",
      items: [{ productId: f.product.id, quantity: "100", rate: "8.10" }],
    });
    expect((await f.balance()).WAREHOUSE.eq(0)).toBe(true);
    const updated = await run({
      type: "savePurchase",
      id: po.id,
      version: po.version,
      supplierId: f.supplier.id,
      supplierReference: randomUUID(),
      purchaseDate: businessDate(),
      notes: "Correct supplier ref",
      reason: "Reference correction",
      items: [{ productId: f.product.id, quantity: "100", rate: "8.10" }],
    });
    expect(
      await db.purchaseHistory.count({ where: { purchaseId: po.id } }),
    ).toBe(2);
    const key = randomUUID();
    const command = {
      type: "postReceipt" as const,
      purchaseItemId: updated.items[0].id,
      quantity: "60",
      expectedQuantity: "70",
      lotReference: "PART-" + randomUUID(),
      reason: "10 pieces short on first load",
    };
    const receipt = await run(command, owner, key);
    expect((await run(command, owner, key)).id).toBe(receipt.id);
    expect((await f.balance()).WAREHOUSE.toFixed(0)).toBe("60");
    expect(
      (await db.purchase.findUniqueOrThrow({ where: { id: po.id } })).status,
    ).toBe("PARTIALLY_RECEIVED");
    await expect(
      run({
        ...command,
        quantity: "41",
        expectedQuantity: "40",
        lotReference: randomUUID(),
      }),
    ).rejects.toThrow("exceeds");
    await run({
      ...command,
      quantity: "40",
      expectedQuantity: "40",
      lotReference: randomUUID(),
      reason: "",
    });
    expect(
      (await db.purchase.findUniqueOrThrow({ where: { id: po.id } })).status,
    ).toBe("RECEIVED");
    evidence.UAT04 = { purchase: po.id, receipts: [60, 40], result: "Passed" };
  });
  it("UAT05 1000 received, 500 reserved/loaded, 480 delivered and 20 physically returned", async () => {
    const f = await fixture();
    await f.receive();
    const order = await f.order();
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    const { plan, trip } = await dispatch(order.id);
    expect((await f.balance()).WAREHOUSE.toFixed(0)).toBe("500");
    expect((await f.balance()).TRANSIT.toFixed(0)).toBe("500");
    const delivery = await run(
      {
        type: "deliver",
        dispatchItemId: plan.items[0].id,
        delivered: "480",
        returned: "20",
        lost: "0",
        unresolved: "0",
        acknowledgement: "Shop manager",
        notes: "20 refused, returning in vehicle",
        reason: "Customer accepted 480 only",
      },
      driver,
    );
    let b = await f.balance();
    expect(b.WAREHOUSE.toFixed(0)).toBe("500");
    expect(b.RETURN_PENDING.toFixed(0)).toBe("20");
    const discrepancy = await db.deliveryDiscrepancy.findFirstOrThrow({
      where: { deliveryId: delivery.id, kind: "RETURNED" },
    });
    await run({
      type: "receiveReturn",
      outcome: "SALEABLE",
      discrepancyId: discrepancy.id,
      reason: "20 saleable pieces physically counted at warehouse",
    });
    b = await f.balance();
    expect(b.WAREHOUSE.toFixed(0)).toBe("520");
    expect(b.available.toFixed(0)).toBe("520");
    expect(b.DELIVERED.toFixed(0)).toBe("480");
    expect(b.TRANSIT.plus(b.RETURN_PENDING).eq(0)).toBe(true);
    expect(b.EXTERNAL.plus(b.WAREHOUSE).plus(b.DELIVERED).eq(0)).toBe(true);
    expect(
      (await db.salesOrder.findUniqueOrThrow({ where: { id: order.id } }))
        .status,
    ).toBe("PARTIALLY_DELIVERED");
    await expect(
      db.stockMovement.updateMany({
        where: { productId: f.product.id },
        data: { reason: "Tamper" },
      }),
    ).rejects.toThrow();
    const report = (await readTrading(owner, "stock", {
      id: f.product.id,
    })) as unknown as { difference: string }[];
    expect(report[0].difference).toBe("0.000");
    evidence.UAT05 = {
      product: f.product.id,
      order: order.id,
      trip: trip.id,
      dispatch: plan.id,
      delivery: delivery.id,
      received: 1000,
      warehouse: 520,
      delivered: 480,
      inTransit: 0,
      returnsPending: 0,
      unexplainedDifference: 0,
      result: "Passed",
    };
  });
  it("UAT06 rejected delivery, unresolved custody, shortage resolution and return receipt", async () => {
    const f = await fixture();
    await f.receive("50");
    const order = await f.order("50");
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    const { plan } = await dispatch(order.id, driver, "50");
    const result = await run(
      {
        type: "deliver",
        dispatchItemId: plan.items[0].id,
        delivered: "0",
        returned: "40",
        lost: "0",
        unresolved: "10",
        acknowledgement: "",
        notes: "Rejected at shop",
        reason: "Shop closed; 10 pieces missing",
      },
      driver,
    );
    expect((await f.balance()).TRANSIT.toFixed(0)).toBe("10");
    expect(
      (await db.salesOrder.findUniqueOrThrow({ where: { id: order.id } }))
        .status,
    ).toBe("EXCEPTION");
    const missing = await db.deliveryDiscrepancy.findFirstOrThrow({
      where: { deliveryId: result.id, kind: "UNRESOLVED" },
    });
    await run({
      type: "resolveShortage",
      discrepancyId: missing.id,
      outcome: "LOST",
      reason: "Owner verified missing 10 pieces",
    });
    const returned = await db.deliveryDiscrepancy.findFirstOrThrow({
      where: { deliveryId: result.id, kind: "RETURNED" },
    });
    await run({
      type: "receiveReturn",
      outcome: "SALEABLE",
      discrepancyId: returned.id,
      reason: "Counted 40 saleable pieces",
    });
    const b = await f.balance();
    expect(b.WAREHOUSE.toFixed(0)).toBe("40");
    expect(b.WASTE.toFixed(0)).toBe("10");
    expect(b.TRANSIT.eq(0)).toBe(true);
    evidence.UAT06 = {
      delivery: result.id,
      returned: 40,
      verifiedLoss: 10,
      result: "Passed",
    };
  });
  it("UAT07 opening stock, wastage, negative stock prevention and reserved stock protection", async () => {
    const f = await fixture();
    await run({
      type: "adjustStock",
      productId: f.product.id,
      quantity: "100",
      direction: "IN",
      kind: "OPENING",
      unitCost: "8.10",
      lotReference: randomUUID(),
      reason: "Verified opening physical count",
    });
    await expect(
      run({
        type: "adjustStock",
        productId: f.product.id,
        quantity: "1",
        direction: "IN",
        kind: "OPENING",
        unitCost: "8.10",
        lotReference: randomUUID(),
        reason: "Duplicate opening",
      }),
    ).rejects.toThrow("first movement");
    const order = await f.order("90");
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    await expect(
      run({
        type: "adjustStock",
        productId: f.product.id,
        quantity: "11",
        direction: "OUT",
        kind: "MORTALITY",
        reason: "Attempted shortage",
      }),
    ).rejects.toThrow("reserved");
    await run({
      type: "adjustStock",
      productId: f.product.id,
      quantity: "10",
      direction: "OUT",
      kind: "WASTAGE",
      reason: "Verified spoilage",
    });
    expect((await f.balance()).available.eq(0)).toBe(true);
    evidence.UAT07 = { product: f.product.id, wastage: 10, result: "Passed" };
  });
  it("UAT08 concurrent reservations, competing dispatches and replay identity", async () => {
    const f = await fixture();
    await f.receive("100");
    const a = await f.order("80"),
      b = await f.order("80");
    const outcomes = await Promise.allSettled([
      run({ type: "confirmOrder", id: a.id, version: a.version }),
      run({ type: "confirmOrder", id: b.id, version: b.version }),
    ]);
    expect(outcomes.every((o) => o.status === "fulfilled")).toBe(true);
    const bal = await f.balance();
    expect(bal.reserved.toFixed(0)).toBe("100");
    expect(bal.available.eq(0)).toBe(true);
    const reserved = await db.stockReservation.findFirstOrThrow({
      where: { productId: f.product.id, quantity: { gte: "80" } },
    });
    const trip = await run({
      type: "createTrip",
      driverId: driver,
      vehicle: "Concurrency test",
      plannedDate: businessDate(),
    });
    const plan1 = await run({
      type: "planDispatch",
      tripId: trip.id,
      items: [{ orderItemId: reserved.orderItemId, quantity: "80" }],
    });
    const plan2 = await run({
      type: "planDispatch",
      tripId: trip.id,
      items: [{ orderItemId: reserved.orderItemId, quantity: "80" }],
    });
    const dispatches = await Promise.allSettled([
      run({ type: "confirmDispatch", id: plan1.id }),
      run({ type: "confirmDispatch", id: plan2.id }),
    ]);
    expect(dispatches.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    const posted = await db.dispatch.findFirstOrThrow({
      where: { tripId: trip.id, status: "CONFIRMED" },
    });
    const key = randomUUID();
    await run({ type: "confirmDispatch", id: posted.id }, owner, key);
    await run({ type: "confirmDispatch", id: posted.id }, owner, key);
    await expect(
      run(
        {
          type: "confirmDispatch",
          id: plan2.id === posted.id ? plan1.id : plan2.id,
        },
        owner,
        key,
      ),
    ).rejects.toThrow("Idempotency");
    expect((await f.balance()).TRANSIT.toFixed(0)).toBe("80");
    evidence.UAT08 = {
      concurrentReservations: 2,
      reserved: 100,
      concurrentDispatches: 2,
      successfulDispatches: 1,
      inTransit: 80,
      result: "Passed; database engine recorded above",
    };
  });
  it("UAT08b multi-order dispatch is atomic when one line exceeds its reservation", async () => {
    const f = await fixture();
    await f.receive("100");
    const a = await f.order("30"),
      b = await f.order("40");
    await run({ type: "confirmOrder", id: a.id, version: a.version });
    await run({ type: "confirmOrder", id: b.id, version: b.version });
    const trip = await run({
      type: "createTrip",
      driverId: driver,
      vehicle: "Multi-order trip",
      plannedDate: businessDate(),
    });
    const invalid = await run({
      type: "planDispatch",
      tripId: trip.id,
      items: [
        { orderItemId: a.items[0].id, quantity: "30" },
        { orderItemId: b.items[0].id, quantity: "41" },
      ],
    });
    await expect(
      run({ type: "confirmDispatch", id: invalid.id }),
    ).rejects.toThrow();
    expect((await f.balance()).TRANSIT.toFixed(0)).toBe("0");
    expect((await f.balance()).reserved.toFixed(0)).toBe("70");
    const valid = await run({
      type: "planDispatch",
      tripId: trip.id,
      items: [
        { orderItemId: a.items[0].id, quantity: "30" },
        { orderItemId: b.items[0].id, quantity: "40" },
      ],
    });
    await run({ type: "confirmDispatch", id: valid.id });
    expect((await f.balance()).TRANSIT.toFixed(0)).toBe("70");
  });
  it("UAT06b damaged returns never become available stock", async () => {
    const f = await fixture();
    await f.receive("10");
    const order = await f.order("10");
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    const { plan } = await dispatch(order.id, driver, "10");
    const delivery = await run(
      {
        type: "deliver",
        dispatchItemId: plan.items[0].id,
        delivered: "0",
        returned: "10",
        lost: "0",
        unresolved: "0",
        acknowledgement: "",
        notes: "Rejected",
        reason: "Packaging damaged",
      },
      driver,
    );
    const discrepancy = await db.deliveryDiscrepancy.findFirstOrThrow({
      where: { deliveryId: delivery.id, kind: "RETURNED" },
    });
    await run({
      type: "receiveReturn",
      outcome: "DAMAGED",
      discrepancyId: discrepancy.id,
      reason: "Owner inspected damaged return",
    });
    expect((await f.balance()).available.toFixed(0)).toBe("0");
    expect((await f.balance()).WASTE.toFixed(0)).toBe("10");
  });
  it("UAT09 role enforcement, own-driver scoping and read-only accountant", async () => {
    const f = await fixture();
    const command = {
      type: "adjustStock" as const,
      productId: f.product.id,
      quantity: "1",
      direction: "IN" as const,
      kind: "ADJUSTMENT" as const,
      unitCost: "8.10",
      lotReference: randomUUID(),
      reason: "Denied",
    };
    for (const actor of [sales, driver, accountant])
      await expect(run(command, actor)).rejects.toThrow("Forbidden");
    await expect(readTrading(driver, "customers")).rejects.toThrow("Forbidden");
    await expect(readTrading(sales, "purchases")).rejects.toThrow("Forbidden");
    expect(mayRead("ACCOUNTANT", "orders")).toBe(true);
    expect(
      Object.values(commandRoles).every(
        (roles) => !roles.includes("ACCOUNTANT"),
      ),
    ).toBe(true);
    await f.receive("5");
    const order = await f.order("5");
    await run({ type: "confirmOrder", id: order.id, version: order.version });
    const { plan } = await dispatch(order.id, driver, "5");
    const other = await db.user.create({
      data: {
        id: randomUUID(),
        name: "Other test driver",
        email: randomUUID() + "@test.local",
        role: "DRIVER",
      },
    });
    await expect(
      run(
        {
          type: "deliver",
          dispatchItemId: plan.items[0].id,
          delivered: "5",
          returned: "0",
          lost: "0",
          unresolved: "0",
          acknowledgement: "Customer",
          notes: "",
          reason: "",
        },
        other.id,
      ),
    ).rejects.toThrow("another driver");
    expect(await readTrading(other.id, "trips")).toEqual([]);
    const driverData = JSON.stringify(await readTrading(driver, "trips"));
    expect(driverData).not.toContain("purchaseRate");
    expect(driverData).not.toContain("sellingRate");
    evidence.UAT09 = {
      roleChecks: "Passed",
      otherDriver: other.id,
      result: "Passed",
    };
  });
  it("UAT10 live dashboard uses correct business-day records and no financial demo totals", async () => {
    const snapshot = (await readTrading(owner, "dashboard")) as unknown as {
      demo: boolean;
      businessDate: string;
      metrics: Record<string, string>;
    };
    expect(snapshot.demo).toBe(false);
    expect(snapshot.businessDate).toBe(businessDate());
    const start = new Date(businessDate() + "T00:00:00+05:30");
    const count = await db.salesOrder.count({
      where: {
        createdAt: { gte: start, lt: new Date(start.getTime() + 86400000) },
      },
    });
    expect(snapshot.metrics.ordersBookedToday).toBe(String(count));
    expect(snapshot.metrics).not.toHaveProperty("cashCollections");
    expect(snapshot.metrics.pendingDeliveries).toBe(
      String(
        await db.dispatchItem.count({
          where: { dispatch: { status: "CONFIRMED" }, delivery: null },
        }),
      ),
    );
    const salesRates = JSON.stringify(await readTrading(sales, "rates"));
    expect(salesRates).not.toContain("purchaseRate");
    const driverDash = (await readTrading(driver, "dashboard")) as unknown as {
      metrics: Record<string, string>;
    };
    expect(driverDash.metrics).not.toHaveProperty("ordersBookedToday");
    evidence.UAT10 = {
      businessDate: snapshot.businessDate,
      ordersBookedToday: count,
      result: "Passed",
    };
  });
});
