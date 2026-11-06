import { beforeAll, afterAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { executeFinance } from "../../src/lib/finance/service";
import {
  initFixture,
  fixture,
  legacy,
  outcome,
  run,
  owner,
  driver,
} from "../helpers/historical";
import { D, businessDate } from "../../src/lib/trading/math";
import type { FinanceCommand } from "../../src/lib/finance/validation";
beforeAll(initFixture);
afterAll(() => db.$disconnect());
export const fin = async (
  command: FinanceCommand,
  actor = owner,
  key = randomUUID(),
) =>
  (await executeFinance(actor, { requestId: key, command })) as unknown as {
    id: string;
    number: string;
    journalId: string;
    items: { id: string }[];
  };
async function sample(
  unit: "PIECE" | "KG" = "PIECE",
  qty = "500",
  gst = false,
  delivered = qty,
) {
  const f = await fixture(unit);
  const product = await db.product.findUniqueOrThrow({
    where: { id: f.product.id },
  });
  await run({
    type: "saveProduct",
    id: product.id,
    version: product.version,
    code: product.code,
    name: product.name,
    description: "Financial test",
    unit,
    sellingRate: "38",
    purchaseRate: "5",
    active: true,
    reason: "Financial fixture agreed rate",
  });
  await f.receive(qty);
  const l = await f.load(qty);
  const d = await run(
    {
      ...outcome(l.loadId, delivered, D(qty).minus(delivered).toString()),
      ...(unit === "KG" ? { measuredWeightKg: delivered } : {}),
    },
    driver,
  );
  const p = await fin({
    type: "configureBilling",
    name: "SK Chicken TEST ONLY",
    address: "Synthetic billing address",
    stateCode: "29",
    registered: gst,
    ...(gst ? { gstin: "29ABCDE1234F1Z5" } : {}),
    prefix: "TST",
    evidence: "Synthetic test configuration; not tax advice",
  });
  const t = await fin({
    type: "configureTax",
    productId: product.id,
    mode: gst ? "GST_INTRA" : "UNREGISTERED",
    hsn: gst ? "9999" : "",
    cgst: gst ? "2.5" : "0",
    sgst: gst ? "2.5" : "0",
    igst: "0",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: businessDate(),
    validTo: businessDate(),
    evidence: "Synthetic arbitrary tax rate for test only",
  });
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: product.id },
  });
  const draft = (quantity = delivered) =>
    fin({
      type: "draftInvoice",
      customerId: f.customer.id,
      profileId: p.id,
      date: businessDate(),
      dueDate: businessDate(),
      stateCode: "29",
      mode: gst ? "GST_INTRA" : "UNREGISTERED",
      reason: "Synthetic delivery billing",
      items: [{ deliveryId: d.id, taxId: t.id, quantity, discount: "0" }],
    });
  const recognise = () =>
    fin({
      type: "recogniseInventory",
      lotId: lot.id,
      date: businessDate(),
      reason: "Match receipt cost",
      evidence: "Synthetic supplier receipt checked",
    });
  return {
    ...f,
    load: l,
    delivery: d,
    profile: p,
    tax: t,
    lot,
    draft,
    recognise,
  };
}
it("FIN-01 500 pieces at INR38 post INR19000 receivable, cost2500 and payable2500", async () => {
  const f = await sample();
  await f.recognise();
  const d = await f.draft();
  const posted = await fin({ type: "postInvoice", id: d.id });
  expect(posted.number).toMatch(/^TST\/\d{2}\/\d{6}$/);
  const j = await db.journalLine.findMany({
    where: { entryId: posted.journalId },
  });
  expect(j.find((l) => l.accountCode === "AR")?.debit.toFixed(2)).toBe(
    "19000.00",
  );
  expect(j.find((l) => l.accountCode === "COGS")?.debit.toFixed(2)).toBe(
    "2500.00",
  );
  const b = await db.journalLine.aggregate({
    where: { supplierId: f.supplier.id },
    _sum: { credit: true },
  });
  expect(b._sum.credit?.toFixed(2)).toBe("2500.00");
});
it("FIN-02 unresolved historical KG and driver-approved loss cannot be drafted", async () => {
  const f = await sample();
  for (const id of [
    "cmvuw88as003dqk7gm4woazyz",
    (
      await db.deliveryDiscrepancy.findUniqueOrThrow({
        where: { id: "cmvuw882z000zqk7gjocx2i14" },
      })
    ).deliveryId,
  ])
    await expect(
      fin({
        type: "draftInvoice",
        customerId: f.customer.id,
        profileId: f.profile.id,
        date: businessDate(),
        dueDate: businessDate(),
        stateCode: "29",
        mode: "UNREGISTERED",
        reason: "Must reject",
        items: [
          { deliveryId: id, taxId: f.tax.id, quantity: "1", discount: "0" },
        ],
      }),
    ).rejects.toThrow("not invoice-ready");
});
it("FIN-03 fractional KG partial invoices retain exact amount and cost; overbilling rejected", async () => {
  const f = await sample("KG", "1.125");
  await f.recognise();
  const a = await f.draft("0.625"),
    b = await f.draft("0.500");
  await fin({ type: "postInvoice", id: a.id });
  await fin({ type: "postInvoice", id: b.id });
  const lines = await db.invoiceItem.findMany({
    where: { deliveryId: f.delivery.id },
  });
  expect(lines.reduce((n, l) => n + Number(l.net), 0)).toBe(42.75);
  expect(lines.reduce((n, l) => n + Number(l.cost), 0)).toBe(5.63);
  await expect(f.draft("0.001")).rejects.toThrow("unbilled");
});
it("FIN-04 configured GST calculation, credit notes and reversal are balanced and bounded", async () => {
  const f = await sample("PIECE", "500", true);
  await f.recognise();
  const d = await f.draft();
  const p = await fin({ type: "postInvoice", id: d.id });
  const item = await db.invoiceItem.findFirstOrThrow({
    where: { invoiceId: d.id },
  });
  expect(item.cgst.toFixed(2)).toBe("475.00");
  expect(item.sgst.toFixed(2)).toBe("475.00");
  const c = await fin({
    type: "creditInvoice",
    invoiceId: d.id,
    net: "1000",
    date: businessDate(),
    reason: "Price allowance",
    evidence: "Synthetic approved credit evidence",
  });
  const note = await db.creditNote.findUniqueOrThrow({ where: { id: c.id } });
  expect(note.cgst.toFixed(2)).toBe("25.00");
  await expect(
    fin({
      type: "creditInvoice",
      invoiceId: d.id,
      net: "19000",
      date: businessDate(),
      reason: "Too much",
      evidence: "Synthetic rejection",
    }),
  ).rejects.toThrow("exceeds");
  await expect(
    fin({
      type: "reverseJournal",
      id: p.journalId,
      date: businessDate(),
      reason: "Reverse invoice",
      evidence: "Synthetic reversal evidence",
    }),
  ).rejects.toThrow();
  await fin({
    type: "reverseJournal",
    id: c.journalId,
    date: businessDate(),
    reason: "Reverse credit first",
    evidence: "Synthetic reversal evidence",
  });
  await fin({
    type: "reverseJournal",
    id: p.journalId,
    date: businessDate(),
    reason: "Reverse original",
    evidence: "Synthetic reversal evidence",
  });
  const b = await db.journalLine.aggregate({
    where: { customerId: f.customer.id },
    _sum: { debit: true, credit: true },
  });
  expect(b._sum.debit?.equals(b._sum.credit!)).toBe(true);
  const again = await f.draft();
  expect(again.id).not.toBe(d.id);
});
it("FIN-05 simultaneous posts and retries do not duplicate delivery billing", async () => {
  const f = await sample();
  await f.recognise();
  const a = await f.draft(),
    b = await f.draft();
  const results = await Promise.allSettled([
    fin({ type: "postInvoice", id: a.id }),
    fin({ type: "postInvoice", id: b.id }),
  ]);
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const f2 = await sample();
  await f2.recognise();
  const d = await f2.draft(),
    key = randomUUID();
  const r = await Promise.all([
    fin({ type: "postInvoice", id: d.id }, owner, key),
    fin({ type: "postInvoice", id: d.id }, owner, key),
  ]);
  expect(r[0].journalId).toBe(r[1].journalId);
});
it("FIN-06 controlled customer/supplier openings, reversal, role and duplicate guards", async () => {
  const f = await sample();
  const cmd: FinanceCommand = {
    type: "openingBalance",
    customerId: f.customer.id,
    reference: randomUUID(),
    amount: "300",
    side: "DEBIT",
    date: businessDate(),
    reason: "Signed opening balance",
    evidence: "Synthetic supporting statement",
  };
  for (const role of ["driver", "sales", "accountant"]) {
    const a = await db.user.findUniqueOrThrow({
      where: { email: role + "@skchicken.local" },
    });
    await expect(fin(cmd, a.id)).rejects.toThrow("Forbidden");
  }
  const a = await fin(cmd);
  await expect(fin(cmd)).rejects.toThrow();
  await fin({
    type: "reverseJournal",
    id: a.journalId,
    date: businessDate(),
    reason: "Correct opening",
    evidence: "Synthetic opening reversal",
  });
  await fin({
    type: "openingBalance",
    supplierId: f.supplier.id,
    reference: randomUUID(),
    amount: "450",
    side: "CREDIT",
    date: businessDate(),
    reason: "Supplier opening",
    evidence: "Synthetic supplier opening",
  });
  const sum = await db.journalLine.aggregate({
    where: { supplierId: f.supplier.id },
    _sum: { credit: true },
  });
  expect(sum._sum.credit?.toFixed(2)).toBe("450.00");
});
it("FIN-07 DB rejects unbalanced or unsupported journals and posted edits", async () => {
  await expect(
    db.journalEntry.create({
      data: {
        kind: "OPENING",
        sourceId: randomUUID(),
        date: businessDate(),
        actorId: owner,
        reason: "Bypass",
        evidence: "Invalid unsupported journal",
        requestId: randomUUID(),
      },
    }),
  ).rejects.toThrow();
  const f = await sample();
  await f.recognise();
  const d = await f.draft();
  await fin({ type: "postInvoice", id: d.id });
  await expect(
    db.invoice.update({ where: { id: d.id }, data: { status: "CANCELLED" } }),
  ).rejects.toThrow();
  const line = await db.invoiceItem.findFirstOrThrow({
    where: { invoiceId: d.id },
  });
  await expect(
    db.invoiceItem.update({ where: { id: line.id }, data: { cost: 0 } }),
  ).rejects.toThrow();
});
it("FIN-08 stock recognition is required and cannot be reversed while invoices depend on it", async () => {
  const f = await sample();
  const d = await f.draft();
  await expect(fin({ type: "postInvoice", id: d.id })).rejects.toThrow(
    "source inventory",
  );
  const r = await f.recognise();
  await expect(f.recognise()).rejects.toThrow("already recognised");
  await fin({ type: "postInvoice", id: d.id });
  await expect(
    fin({
      type: "reverseJournal",
      id: r.journalId,
      date: businessDate(),
      reason: "Bad reversal",
      evidence: "Synthetic guard probe",
    }),
  ).rejects.toThrow();
});
it("FIN-09 registration and unit validation; cancelled draft retains reason in operation", async () => {
  const f = await sample();
  await expect(
    fin({
      type: "draftInvoice",
      customerId: f.customer.id,
      profileId: f.profile.id,
      date: businessDate(),
      dueDate: businessDate(),
      stateCode: "29",
      mode: "GST_INTRA",
      reason: "Invalid",
      items: [
        {
          deliveryId: f.delivery.id,
          taxId: f.tax.id,
          quantity: "1",
          discount: "0",
        },
      ],
    }),
  ).rejects.toThrow("registration");
  await expect(f.draft("0.5")).rejects.toThrow("whole");
  const d = await f.draft(),
    key = randomUUID();
  await fin(
    {
      type: "cancelInvoice",
      id: d.id,
      reason: "Customer requested a new draft",
    },
    owner,
    key,
  );
  const op = await db.financialOperation.findUniqueOrThrow({
    where: { requestId: key },
  });
  expect(JSON.stringify(op.command)).toContain("Customer requested");
  await expect(fin({ type: "postInvoice", id: d.id })).rejects.toThrow("draft");
});
it("FIN-10 historical source immutability and original evidence are preserved", async () => {
  const f = await legacy();
  await run({ type: "scanHistoricalExceptions" });
  const e = await db.historicalException.findFirstOrThrow({
    where: { deliveryId: f.deliveryId },
  });
  await run({
    type: "reviewException",
    exceptionId: e.id,
    expectedSequence: 0,
    decision: "START",
    reason: "Test review",
    evidence: "Synthetic test evidence",
  });
  await expect(
    db.$executeRaw`UPDATE "DeliveryConfirmation" SET delivered=9 WHERE id=${f.deliveryId}`,
  ).rejects.toThrow();
  const h = await db.deliveryConfirmation.findUniqueOrThrow({
    where: { id: "cmvuw88as003dqk7gm4woazyz" },
  });
  expect(h.delivered.toString()).toBe("10");
  expect(h.measuredWeightKg?.toString()).toBe("9");
});

it("FIN-11 draft-time readiness cannot bypass a later hold; DB rejects direct posting", async () => {
  let draftId = "";
  await legacy("KG", true, async (f) => {
    const p = await fin({
      type: "configureBilling",
      name: "Draft gate test",
      address: "Synthetic address",
      stateCode: "29",
      registered: false,
      prefix: "DGT",
      evidence: "Synthetic fixture approval",
    });
    const t = await fin({
      type: "configureTax",
      productId: f.productId,
      mode: "UNREGISTERED",
      hsn: "",
      cgst: "0",
      sgst: "0",
      igst: "0",
      cess: "0",
      stateTaxLabel: "SGST",
      validFrom: businessDate(),
      validTo: businessDate(),
      evidence: "Synthetic no-tax test",
    });
    draftId = (
      await fin({
        type: "draftInvoice",
        customerId: f.customerId,
        profileId: p.id,
        date: businessDate(),
        dueDate: businessDate(),
        stateCode: "29",
        mode: "UNREGISTERED",
        reason: "Snapshot before contradiction",
        items: [
          {
            deliveryId: f.deliveryId,
            taxId: t.id,
            quantity: "10",
            discount: "0",
          },
        ],
      })
    ).id;
  });
  await expect(fin({ type: "postInvoice", id: draftId })).rejects.toThrow(
    "not invoice-ready",
  );
  await expect(
    db.$transaction(async (tx) => {
      const j = await tx.journalEntry.create({
        data: {
          kind: "INVOICE",
          sourceId: draftId,
          date: businessDate(),
          actorId: owner,
          reason: "Direct bypass probe",
          evidence: "Synthetic raw SQL probe",
          requestId: randomUUID(),
        },
      });
      await tx.invoice.update({
        where: { id: draftId },
        data: {
          status: "POSTED",
          journalId: j.id,
          postedAt: new Date(),
          number: "BYPASS",
        },
      });
    }),
  ).rejects.toThrow("not invoice-ready");
  expect(
    (await db.invoice.findUniqueOrThrow({ where: { id: draftId } })).status,
  ).toBe("DRAFT");
});
it("FIN-12 480 delivered of 500 load bills only 480; return receipt is not another sale", async () => {
  const f = await sample("PIECE", "500", false, "480");
  await f.recognise();
  const d = await f.draft();
  await fin({ type: "postInvoice", id: d.id });
  const item = await db.invoiceItem.findFirstOrThrow({
    where: { invoiceId: d.id },
  });
  expect(item.net.toFixed(2)).toBe("18240.00");
  await expect(f.draft("20")).rejects.toThrow("unbilled");
  const returned = await db.deliveryDiscrepancy.findFirstOrThrow({
    where: { deliveryId: f.delivery.id, kind: "RETURNED" },
  });
  await run({
    type: "receiveReturn",
    discrepancyId: returned.id,
    outcome: "SALEABLE",
    reason: "Synthetic physical receipt",
  });
  expect(
    await db.invoice.count({
      where: { customerId: f.customer.id, status: "POSTED" },
    }),
  ).toBe(1);
});
it("FIN-13 partial invoice paise costs conserve tiny source costs", async () => {
  const f = await sample("KG", "0.003");
  await f.recognise();
  const costs = [];
  for (let i = 0; i < 3; i++) {
    const d = await f.draft("0.001");
    await fin({ type: "postInvoice", id: d.id });
    costs.push(
      (
        await db.invoiceItem.findFirstOrThrow({ where: { invoiceId: d.id } })
      ).cost.toFixed(2),
    );
  }
  expect(costs).toEqual(["0.01", "0.00", "0.01"]);
});
it("FIN-14 reversal and replacement inventory recognition preserves source and payable", async () => {
  const f = await sample();
  const a = await f.recognise();
  await fin({
    type: "reverseJournal",
    id: a.journalId,
    date: businessDate(),
    reason: "Correction reference",
    evidence: "Synthetic correction evidence",
  });
  const b = await f.recognise();
  expect(b.id).not.toBe(a.id);
  expect(
    await db.inventoryRecognition.count({ where: { lotId: f.lot.id } }),
  ).toBe(2);
  const d = await f.draft();
  await fin({ type: "postInvoice", id: d.id });
  const bal = await db.journalLine.aggregate({
    where: { supplierId: f.supplier.id },
    _sum: { credit: true, debit: true },
  });
  expect(bal._sum.credit!.minus(bal._sum.debit!).toFixed(2)).toBe("2500.00");
});
it("FIN-15 direct unbalanced and balanced-but-wrong additions are rejected at commit", async () => {
  const f = await sample();
  await f.recognise();
  const d = await f.draft();
  const p = await fin({ type: "postInvoice", id: d.id });
  await expect(
    db.journalLine.create({
      data: {
        entryId: p.journalId,
        accountCode: "AR",
        customerId: f.customer.id,
        debit: "1",
        credit: "0",
      },
    }),
  ).rejects.toThrow("not balanced");
  await expect(
    db.$transaction(async (tx) => {
      await tx.journalLine.create({
        data: {
          entryId: p.journalId,
          accountCode: "AR",
          customerId: f.customer.id,
          debit: "1",
          credit: "0",
        },
      });
      await tx.journalLine.create({
        data: {
          entryId: p.journalId,
          accountCode: "SALES",
          debit: "0",
          credit: "1",
        },
      });
    }),
  ).rejects.toThrow("authoritative source");
  expect(
    (
      await db.journalLine.findFirstOrThrow({
        where: { entryId: p.journalId, accountCode: "AR" },
      })
    ).debit.toFixed(2),
  ).toBe("19000.00");
});
it("FIN-16 configured inter-state and exempt formats reject incompatible registration", async () => {
  const f = await sample("PIECE", "10", true);
  await f.recognise();
  const t = await fin({
    type: "configureTax",
    productId: f.product.id,
    mode: "GST_INTER",
    hsn: "9999",
    cgst: "0",
    sgst: "0",
    igst: "5",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: businessDate(),
    validTo: businessDate(),
    evidence: "Arbitrary synthetic test tax only",
  });
  const d = await fin({
    type: "draftInvoice",
    customerId: f.customer.id,
    profileId: f.profile.id,
    date: businessDate(),
    dueDate: businessDate(),
    stateCode: "27",
    mode: "GST_INTER",
    reason: "Synthetic inter-state test",
    items: [
      {
        deliveryId: f.delivery.id,
        taxId: t.id,
        quantity: "10",
        discount: "10",
      },
    ],
  });
  await fin({ type: "postInvoice", id: d.id });
  const item = await db.invoiceItem.findFirstOrThrow({
    where: { invoiceId: d.id },
  });
  expect(item.net.toFixed(2)).toBe("370.00");
  expect(item.igst.toFixed(2)).toBe("18.50");
  expect(item.cgst.toFixed(2)).toBe("0.00");
  const exempt = await fin({
    type: "configureTax",
    productId: f.product.id,
    mode: "EXEMPT",
    hsn: "9999",
    cgst: "0",
    sgst: "0",
    igst: "0",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: businessDate(),
    validTo: businessDate(),
    evidence: "Synthetic exemption configuration",
  });
  expect(exempt.id).toBeTruthy();
  await expect(
    fin({
      type: "configureTax",
      productId: f.product.id,
      mode: "EXEMPT",
      hsn: "9999",
      cgst: "1",
      sgst: "0",
      igst: "0",
      cess: "0",
      stateTaxLabel: "SGST",
      validFrom: businessDate(),
      validTo: businessDate(),
      evidence: "Invalid exemption test",
    }),
  ).rejects.toThrow("conflict");
});

it("FIN-17 corrected historical KG bills authoritative quantity and freezes review evidence", async () => {
  const f = await legacy();
  await run({ type: "scanHistoricalExceptions" });
  const exception = await db.historicalException.findFirstOrThrow({
    where: { deliveryId: f.deliveryId },
  });
  const review = {
    type: "reviewException" as const,
    exceptionId: exception.id,
    reason: "Synthetic weighbridge decision",
    evidence: "Test-only weight ticket: 9 KG",
  };
  await run({ ...review, decision: "START", expectedSequence: 0 });
  await run({
    ...review,
    decision: "CORRECT_KG",
    correctedQuantity: "9",
    expectedSequence: 1,
  });
  const approved = await db.exceptionReview.findFirstOrThrow({
    where: { exceptionId: exception.id, status: "RESOLVED" },
  });
  const config = await sample();
  const tax = await fin({
    type: "configureTax",
    productId: f.product.id,
    mode: "UNREGISTERED",
    hsn: "",
    cgst: "0",
    sgst: "0",
    igst: "0",
    cess: "0",
    stateTaxLabel: "SGST",
    validFrom: businessDate(),
    validTo: businessDate(),
    evidence: "Test non-GST rule",
  });
  const lot = await db.stockLot.findFirstOrThrow({
    where: { productId: f.product.id },
  });
  await fin({
    type: "recogniseInventory",
    lotId: lot.id,
    date: businessDate(),
    reason: "Test receipt",
    evidence: "Synthetic purchase 10 KG at INR5",
  });
  const draft = await fin({
    type: "draftInvoice",
    customerId: f.customer.id,
    profileId: config.profile.id,
    date: businessDate(),
    dueDate: businessDate(),
    stateCode: "29",
    mode: "UNREGISTERED",
    reason: "Reviewed authoritative delivery",
    items: [
      { deliveryId: f.deliveryId, taxId: tax.id, quantity: "9", discount: "0" },
    ],
  });
  await fin({ type: "postInvoice", id: draft.id });
  const invoice = await db.invoice.findUniqueOrThrow({
    where: { id: draft.id },
    include: { items: true },
  });
  expect(invoice.items[0].quantity.toFixed(3)).toBe("9.000");
  expect(invoice.items[0].net.toFixed(2)).toBe("111.15");
  expect(invoice.items[0].cost.toFixed(2)).toBe("45.00");
  expect(invoice.postingEvidence).toEqual([
    {
      invoiceItemId: invoice.items[0].id,
      deliveryId: f.deliveryId,
      authoritativeDelivered: 9,
      ledgerCost: 45,
      reviewIds: [approved.id],
    },
  ]);
  await expect(
    db.invoice.update({
      where: { id: draft.id },
      data: { postingEvidence: [] },
    }),
  ).rejects.toThrow();
  const original = await db.deliveryConfirmation.findUniqueOrThrow({
    where: { id: f.deliveryId },
  });
  expect(original.delivered.toFixed(3)).toBe("10.000");
  expect(original.measuredWeightKg?.toFixed(3)).toBe("9.000");
});

it("FIN-18 database clock uses UTC and default timestamps match application instants", async () => {
  const [clock] = await db.$queryRaw<
    { zone: string; drift: number }[]
  >`SELECT current_setting('TimeZone') AS zone, abs(extract(epoch from (CURRENT_TIMESTAMP::timestamp - (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'))))::float AS drift`;
  expect(clock.zone).toBe("UTC");
  expect(clock.drift).toBe(0);
  const f = await sample("PIECE", "1");
  const d = await f.draft();
  const start = Date.now();
  await f.recognise();
  await fin({ type: "postInvoice", id: d.id });
  const posted = await db.invoice.findUniqueOrThrow({ where: { id: d.id } });
  expect(posted.postedAt!.getTime()).toBeGreaterThanOrEqual(start - 1000);
  expect(posted.postedAt!.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
});
