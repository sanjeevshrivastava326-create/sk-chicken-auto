import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { stockBalance } from "../../src/lib/trading/service";
import { readTrading } from "../../src/lib/trading/queries";
import {
  deliveryReadiness,
  requireInvoiceReadyDelivery,
} from "../../src/lib/trading/billing-readiness";
import {
  fixture,
  outcome,
  initFixture,
  legacy,
  run,
  owner,
  driver,
} from "../helpers/historical";
import type { Command } from "../../src/lib/trading/validation";
beforeAll(initFixture);
afterAll(() => db.$disconnect());
const gate = async (id: string) => (await deliveryReadiness(db, [id]))[0];
async function scan(id: string) {
  await run({ type: "scanHistoricalExceptions" });
  return db.historicalException.findFirstOrThrow({ where: { deliveryId: id } });
}
const decision = (
  id: string,
  action: Extract<Command, { type: "reviewException" }>["decision"],
  sequence = 1,
  quantity?: string,
): Command => ({
  type: "reviewException",
  exceptionId: id,
  expectedSequence: sequence,
  decision: action,
  correctedQuantity: quantity,
  reason: "Synthetic evidence-backed review",
  evidence: "Test weighbridge / custody reference 22",
});
const start = (id: string) => run(decision(id, "START", 0));
it("HIST-01 live invalid KG is blocked before scan; only failing records are captured", async () => {
  const f = await legacy();
  expect((await gate(f.deliveryId)).invoiceReady).toBe(false);
  await expect(
    db.$transaction((tx) => requireInvoiceReadyDelivery(tx, f.deliveryId)),
  ).rejects.toThrow("not invoice-ready");
  const report = (await readTrading(owner, "stock", { id: f.product.id })) as {
    historicalHolds: string;
  }[];
  expect(report[0].historicalHolds).toBe("1");
  const issue = await scan(f.deliveryId);
  expect(issue.origin).toBe("AUTOMATED_TEST");
  await run({ type: "scanHistoricalExceptions" });
  expect(
    await db.historicalException.count({ where: { deliveryId: f.deliveryId } }),
  ).toBe(1);
  await expect(
    db.historicalException.create({
      data: {
        id: randomUUID(),
        kind: "KG_CONFLICT",
        sourceId: randomUUID(),
        deliveryId: f.deliveryId,
        origin: "AUTOMATED_TEST",
        sourceSnapshot: {},
      },
    }),
  ).rejects.toThrow("No matching integrity failure");
});
it("HIST-02 evidenced KG reduction retains original, conserves quantity/cost and receives return", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  await run(decision(e.id, "CORRECT_KG", 1, "9"));
  const original = await db.deliveryConfirmation.findUniqueOrThrow({
    where: { id: f.deliveryId },
  });
  expect(original.delivered.toFixed(3)).toBe("10.000");
  expect(original.measuredWeightKg?.toFixed(3)).toBe("9.000");
  const g = await gate(f.deliveryId);
  expect(g.invoiceReady).toBe(true);
  expect(g.authoritativeDelivered?.toFixed(3)).toBe("9.000");
  let b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.DELIVERED.toFixed(3)).toBe("9.000");
  expect(b.RETURN_PENDING.toFixed(3)).toBe("1.000");
  const move = await db.stockMovement.findFirstOrThrow({
    where: { productId: f.product.id, kind: "HISTORICAL_CORRECTION" },
  });
  expect(move.costAmount.toFixed(2)).toBe("5.00");
  expect(move.reviewId).not.toBeNull();
  const x = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: f.deliveryId, kind: "RETURNED" },
  });
  await run({
    type: "receiveReturn",
    discrepancyId: x.id,
    outcome: "SALEABLE",
    reason: "Verified physical return test",
  });
  b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WAREHOUSE.toFixed(3)).toBe("1.000");
  expect(b.RETURN_PENDING.toFixed(3)).toBe("0.000");
  expect(
    (await db.salesOrder.findUniqueOrThrow({ where: { id: f.load.order.id } }))
      .status,
  ).toBe("PARTIALLY_DELIVERED");
  expect(
    (await db.trip.findUniqueOrThrow({ where: { id: f.load.trip.id } })).status,
  ).toBe("COMPLETED");
  const reviews = await db.exceptionReview.findMany({
    where: { exceptionId: e.id },
  });
  expect(reviews).toHaveLength(2);
  expect(
    reviews.every(
      (r) => r.reviewerId === owner && r.reason && r.evidence && r.createdAt,
    ),
  ).toBe(true);
});
it("HIST-03 evidence confirms original 10kg without inventing stock movement", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  await run(decision(e.id, "CORRECT_KG", 1, "10"));
  expect((await gate(f.deliveryId)).authoritativeDelivered?.toFixed(3)).toBe(
    "10.000",
  );
  expect(
    await db.stockMovement.count({
      where: { productId: f.product.id, kind: "HISTORICAL_CORRECTION" },
    }),
  ).toBe(0);
});
it("HIST-04 rejected KG correction remains blocked and retains all stock", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  await run(decision(e.id, "REJECT"));
  expect((await gate(f.deliveryId)).invoiceReady).toBe(false);
  expect(
    (
      await db.$transaction((tx) => stockBalance(tx, f.product.id))
    ).DELIVERED.toFixed(3),
  ).toBe("10.000");
  await expect(run(decision(e.id, "CORRECT_KG", 2, "9"))).rejects.toThrow(
    "immutable",
  );
});
it("HIST-05 legacy driver approval detected; independent Owner approval does not duplicate waste", async () => {
  const f = await legacy("LOSS");
  const e = await scan(f.deliveryId);
  expect(e.kind).toBe("UNAUTHORISED_LOSS");
  expect((await gate(f.deliveryId)).invoiceReady).toBe(false);
  await start(e.id);
  await run(decision(e.id, "APPROVE_LOSS"));
  expect((await gate(f.deliveryId)).invoiceReady).toBe(true);
  expect(
    (
      await db.deliveryDiscrepancy.findUniqueOrThrow({
        where: { id: f.discrepancyId! },
      })
    ).resolvedBy,
  ).toBe(driver);
  const b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WASTE.toFixed(3)).toBe("2.000");
  expect(b.DELIVERED.toFixed(3)).toBe("8.000");
  expect(
    await db.stockMovement.count({
      where: { productId: f.product.id, to: "WASTE" },
    }),
  ).toBe(1);
});
it("HIST-06 rejected loss restores unresolved custody; verified return reconciles", async () => {
  const f = await legacy("LOSS");
  const e = await scan(f.deliveryId);
  await start(e.id);
  await run(decision(e.id, "REJECT"));
  let b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WASTE.toFixed(3)).toBe("0.000");
  expect(b.TRANSIT.toFixed(3)).toBe("2.000");
  const x = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: f.deliveryId, kind: "UNRESOLVED" },
  });
  await run({
    type: "resolveShortage",
    discrepancyId: x.id,
    outcome: "RETURNED",
    reason: "Synthetic stock located and returned",
  });
  const returned = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: f.deliveryId, kind: "RETURNED", resolvedAt: null },
  });
  await run({
    type: "receiveReturn",
    discrepancyId: returned.id,
    outcome: "SALEABLE",
    reason: "Synthetic warehouse verification",
  });
  b = await db.$transaction((tx) => stockBalance(tx, f.product.id));
  expect(b.WAREHOUSE.toFixed(3)).toBe("2.000");
  expect(b.TRANSIT.toFixed(3)).toBe("0.000");
  expect(b.DELIVERED.toFixed(3)).toBe("8.000");
  expect((await gate(f.deliveryId)).invoiceReady).toBe(false);
});
it("HIST-07 non-Owner decisions and sensitive reads are denied; immutable DB history", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  for (const role of ["sales", "driver", "accountant"]) {
    const actor = (
      await db.user.findUniqueOrThrow({
        where: { email: role + "@skchicken.local" },
      })
    ).id;
    await expect(run(decision(e.id, "START", 0), actor)).rejects.toThrow(
      "Forbidden",
    );
    if (role !== "accountant")
      await expect(readTrading(actor, "exceptions")).rejects.toThrow(
        "Forbidden",
      );
  }
  await expect(
    db.exceptionReview.create({
      data: {
        exceptionId: e.id,
        sequence: 1,
        status: "UNDER_REVIEW",
        decision: "START",
        beforeQuantity: 0,
        originalValues: {},
        reason: "Invalid actor",
        evidence: "Unauthorized test",
        reviewerId: driver,
        requestId: randomUUID(),
      },
    }),
  ).rejects.toThrow("Only active Owner");
  await start(e.id);
  const r = await db.exceptionReview.findFirstOrThrow({
    where: { exceptionId: e.id },
  });
  await expect(
    db.exceptionReview.update({
      where: { id: r.id },
      data: { reason: "silent edit" },
    }),
  ).rejects.toThrow();
  await expect(
    db.exceptionReview.delete({ where: { id: r.id } }),
  ).rejects.toThrow();
  await expect(
    db.historicalProvenance.create({
      data: {
        deliveryId: randomUUID(),
        origin: "AUTOMATED_TEST",
        evidence: "forgery",
      },
    }),
  ).rejects.toThrow();
});
it("HIST-08 retry and simultaneous decisions produce exactly one correction", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  const c = decision(e.id, "CORRECT_KG", 1, "9"),
    key = randomUUID();
  const [a, b] = await Promise.all([run(c, owner, key), run(c, owner, key)]);
  expect(a.id).toBe(b.id);
  expect(await db.stockMovement.count({ where: { reviewId: a.id } })).toBe(1);
  const f2 = await legacy();
  const e2 = await scan(f2.deliveryId);
  await start(e2.id);
  const results = await Promise.allSettled([
    run(decision(e2.id, "CORRECT_KG", 1, "9")),
    run(decision(e2.id, "REJECT")),
  ]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(
    await db.exceptionReview.count({ where: { exceptionId: e2.id } }),
  ).toBe(2);
});
it("HIST-09 unknown origin cannot become a fixture; proven fixture quarantine blocks billing permanently", async () => {
  const f = await legacy("KG", false);
  const e = await scan(f.deliveryId);
  expect(e.origin).toBe("UNKNOWN");
  await start(e.id);
  await expect(run(decision(e.id, "QUARANTINE_FIXTURE"))).rejects.toThrow(
    "Unknown or real",
  );
  const f2 = await legacy();
  const e2 = await scan(f2.deliveryId);
  await start(e2.id);
  await run(decision(e2.id, "QUARANTINE_FIXTURE"));
  const g = await gate(f2.deliveryId);
  expect(g.quarantined).toBe(true);
  expect(g.invoiceReady).toBe(false);
  expect(g.authoritativeDelivered).toBeNull();
  expect(g.ledgerDelivered.toFixed(3)).toBe("10.000");
});
it("HIST-10 original H01/H02 evidence retained and held; unsupported increases rejected", async () => {
  const original = await db.deliveryConfirmation.findUniqueOrThrow({
    where: { id: "cmvuw88as003dqk7gm4woazyz" },
  });
  expect(original.delivered.toFixed(3)).toBe("10.000");
  expect(original.measuredWeightKg?.toFixed(3)).toBe("9.000");
  expect((await gate(original.id)).invoiceReady).toBe(false);
  const x = await db.deliveryDiscrepancy.findUniqueOrThrow({
    where: { id: "cmvuw882z000zqk7gjocx2i14" },
  });
  expect(x.resolvedBy).toBe(driver);
  expect(x.quantity.toFixed(3)).toBe("10.000");
  expect((await gate(x.deliveryId)).invoiceReady).toBe(false);
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  await expect(run(decision(e.id, "CORRECT_KG", 1, "11"))).rejects.toThrow(
    "Increased delivery",
  );
});

it("HIST-11 valid KG remains unflagged and invoice gate returns authoritative quantity", async () => {
  const f = await fixture("KG");
  await f.receive("10");
  const l = await f.load("10");
  const d = await run(
    { ...outcome(l.loadId, "10"), measuredWeightKg: "10" },
    driver,
  );
  await run({ type: "scanHistoricalExceptions" });
  expect(
    await db.historicalException.count({ where: { deliveryId: d.id } }),
  ).toBe(0);
  const value = await db.$transaction((tx) =>
    requireInvoiceReadyDelivery(tx, d.id),
  );
  expect(value.authoritativeDelivered?.toFixed(3)).toBe("10.000");
});
it("HIST-12 corrected reports use net ledger; DB rejects unsupported and duplicate corrections", async () => {
  const f = await legacy();
  const e = await scan(f.deliveryId);
  await start(e.id);
  await expect(
    db.exceptionReview.create({
      data: {
        exceptionId: e.id,
        sequence: 2,
        status: "RESOLVED",
        decision: "CORRECT_KG",
        correctedQuantity: 11,
        beforeQuantity: 0,
        originalValues: {},
        reason: "test",
        evidence: "invalid test",
        reviewerId: owner,
        requestId: randomUUID(),
      },
    }),
  ).rejects.toThrow("cannot increase");
  const before = (await readTrading(owner, "dashboard")) as {
    metrics: { deliveredKgToday: string };
  };
  const r = await run(decision(e.id, "CORRECT_KG", 1, "9"));
  const after = (await readTrading(owner, "dashboard")) as {
    metrics: { deliveredKgToday: string };
  };
  expect(
    Number(before.metrics.deliveredKgToday) -
      Number(after.metrics.deliveredKgToday),
  ).toBeCloseTo(1, 3);
  const orders = (await readTrading(owner, "orders", {
    id: f.load.order.id,
  })) as { items: { delivered: string }[] }[];
  expect(orders[0].items[0].delivered).toBe("9.000");
  const m = await db.stockMovement.findFirstOrThrow({
    where: { reviewId: r.id },
  });
  await expect(
    db.stockMovement.create({
      data: {
        productId: m.productId,
        lotId: m.lotId,
        from: m.from,
        to: m.to,
        quantity: m.quantity,
        kind: m.kind,
        sourceId: m.sourceId,
        dispatchItemId: m.dispatchItemId,
        reason: m.reason,
        actorId: m.actorId,
        postingKey: m.postingKey,
        reviewId: m.reviewId,
      },
    }),
  ).rejects.toThrow("Duplicate or excessive");
  expect(await db.stockMovement.count({ where: { reviewId: r.id } })).toBe(1);
  expect(
    await db.auditLog.count({ where: { entityId: r.id, actorId: owner } }),
  ).toBe(1);
});
