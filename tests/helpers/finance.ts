import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { executeFinance } from "../../src/lib/finance/service";
import { fixture, outcome, run, owner, driver } from "./historical";
import { D, businessDate } from "../../src/lib/trading/math";
import type { FinanceCommand } from "../../src/lib/finance/validation";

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
export async function sample(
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
