// Only disposable local fixtures; legacy imports are explicit and never touch existing rows.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parse } from "dotenv";
import pg from "pg";
import { db } from "../../src/lib/db";
import { executeTrading } from "../../src/lib/trading/service";
import { businessDate } from "../../src/lib/trading/math";
import type { Command } from "../../src/lib/trading/validation";
type Result = {
  id: string;
  version: number;
  items: { id: string }[];
  addresses: { id: string }[];
};
export let owner: string, driver: string;
export const run = async (
  command: Command,
  actor = owner,
  requestId = randomUUID(),
) => (await executeTrading(actor, { requestId, command })) as unknown as Result;
export async function initFixture() {
  if (
    process.env.ALLOW_DEMO_SEED !== "true" ||
    process.env.NODE_ENV === "production" ||
    new URL(process.env.DATABASE_URL!).hostname !== "127.0.0.1"
  )
    throw Error("Disposable local DB required");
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
}
export async function fixture(unit: "PIECE" | "KG" = "PIECE") {
  const suffix = randomUUID().slice(0, 8);
  const product = await run({
    type: "saveProduct",
    code: "HIST-P-" + suffix,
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
    code: "HIST-C-" + suffix,
    name: "Audit customer " + suffix,
    contact: "Audit contact",
    mobile: "9876543210",
    billingAddress: "Audit billing",
    addresses: [{ label: "Kitchen", address: "Audit kitchen" }],
  });
  const supplier = await run({
    type: "saveSupplier",
    code: "HIST-S-" + suffix,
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
      vehicle: "HIST-" + suffix,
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
export const outcome = (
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

export async function legacy(
  kind: "KG" | "LOSS" = "KG",
  trusted = true,
  beforeLegacyImport?: (data: {
    deliveryId: string;
    productId: string;
    customerId: string;
  }) => Promise<void>,
) {
  const f = await fixture(kind === "KG" ? "KG" : "PIECE");
  await f.receive("10");
  const load = await f.load("10");
  const d = await run(
    {
      ...outcome(
        load.loadId,
        kind === "KG" ? "10" : "8",
        "0",
        kind === "KG" ? "0" : "2",
      ),
      ...(kind === "KG" ? { measuredWeightKg: "10" } : {}),
    },
    driver,
  );
  if (beforeLegacyImport)
    await beforeLegacyImport({
      deliveryId: d.id,
      productId: f.product.id,
      customerId: f.customer.id,
    });
  const x =
    kind === "LOSS"
      ? await db.deliveryDiscrepancy.findFirstOrThrow({
          where: { deliveryId: d.id, kind: "LOST" },
        })
      : null;
  if (x)
    await run({
      type: "resolveShortage",
      discrepancyId: x.id,
      outcome: "LOST",
      reason: "Synthetic pre-remediation fixture",
    });
  // TEST_ADMIN_DATABASE_URL is set by scripts/use-test-db.mjs for the _test database.
  const connectionString =
    process.env.TEST_ADMIN_DATABASE_URL ??
    parse(await readFile(".env.admin")).MIGRATION_DATABASE_URL;
  if (new URL(connectionString).hostname !== "127.0.0.1")
    throw Error("Admin must be local");
  const admin = new pg.Client({ connectionString });
  await admin.connect();
  try {
    await admin.query("BEGIN");
    // Reproduce a pre-guard import on ONLY the fresh fixture, under one DDL transaction.
    // Rollback restores triggers on every error; normal rejection tests run with all guards enabled.
    if (x) {
      await admin.query(
        'ALTER TABLE "DeliveryDiscrepancy" DISABLE TRIGGER discrepancy_approval_guard',
      );
      await admin.query(
        'UPDATE "DeliveryDiscrepancy" SET "resolvedBy"=$1 WHERE id=$2',
        [driver, x.id],
      );
      await admin.query(
        'ALTER TABLE "DeliveryDiscrepancy" ENABLE TRIGGER discrepancy_approval_guard',
      );
    } else {
      await admin.query(
        'ALTER TABLE "DeliveryConfirmation" DISABLE TRIGGER delivery_immutable',
      );
      await admin.query(
        'UPDATE "DeliveryConfirmation" SET "measuredWeightKg"=9 WHERE id=$1',
        [d.id],
      );
      await admin.query(
        'ALTER TABLE "DeliveryConfirmation" ENABLE TRIGGER delivery_immutable',
      );
    }
    if (trusted)
      await admin.query(
        'INSERT INTO "HistoricalProvenance" ("deliveryId",origin,evidence) VALUES ($1,$2,$3)',
        [
          d.id,
          "AUTOMATED_TEST",
          "tests/helpers/historical.ts: explicit legacy fixture " +
            f.product.id,
        ],
      );
    await admin.query("COMMIT");
  } catch (error) {
    await admin.query("ROLLBACK");
    throw error;
  } finally {
    await admin.end();
  }
  return { ...f, load, deliveryId: d.id, discrepancyId: x?.id };
}
