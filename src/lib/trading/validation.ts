import { z } from "zod";
export const id = z.string().min(1).max(80);
const text = z.string().trim().min(1).max(200);
const note = z.string().trim().max(2000).default("");
export const money = z
  .string()
  .regex(
    /^\d{1,10}(\.\d{1,2})?$/,
    "Use a non-negative amount with at most 2 decimals",
  );
export const quantity = z
  .string()
  .regex(
    /^\d{1,10}(\.\d{1,3})?$/,
    "Use a non-negative quantity with at most 3 decimals",
  );
export const date = z.iso.date();
const version = z.number().int().positive();
const mobile = z
  .string()
  .regex(/^\+?[0-9]{10,15}$/, "Enter 10-15 digits, optionally prefixed with +");
const gstin = z
  .string()
  .regex(
    /^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/,
    "Enter a 15-character GSTIN or leave blank",
  )
  .optional();
const orderLine = z
  .object({ productId: id, quantity, rate: money.optional() })
  .strict();
const purchaseLine = z
  .object({ productId: id, quantity, rate: money })
  .strict();
export const commandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("scanHistoricalExceptions") }).strict(),
  z
    .object({
      type: z.literal("reviewException"),
      exceptionId: id,
      expectedSequence: z.number().int().min(0),
      decision: z.enum([
        "START",
        "CORRECT_KG",
        "APPROVE_LOSS",
        "REJECT",
        "QUARANTINE_FIXTURE",
      ]),
      correctedQuantity: quantity.optional(),
      reason: text,
      evidence: z.string().trim().min(5).max(2000),
    })
    .strict(),
  z
    .object({
      type: z.literal("saveCustomer"),
      id: id.optional(),
      version: version.optional(),
      code: text,
      name: text,
      contact: text,
      mobile,
      whatsapp: z.union([mobile, z.literal("")]).optional(),
      billingAddress: text,
      gstin,
      creditLimit: money.optional(),
      paymentTermsDays: z.number().int().min(0).max(365).optional(),
      active: z.boolean().optional(),
      addresses: z
        .array(
          z.object({ id: id.optional(), label: text, address: text }).strict(),
        )
        .min(1)
        .max(20),
    })
    .strict(),
  z
    .object({
      type: z.literal("saveSupplier"),
      id: id.optional(),
      version: version.optional(),
      code: text,
      name: text,
      contact: text,
      mobile,
      address: text,
      gstin,
      paymentTermsDays: z.number().int().min(0).max(365),
      active: z.boolean(),
      products: z
        .array(z.object({ productId: id, purchaseRate: money }).strict())
        .max(100),
    })
    .strict(),
  z
    .object({
      type: z.literal("saveProduct"),
      id: id.optional(),
      version: version.optional(),
      code: text,
      name: text,
      description: note,
      category: z.string().max(100).optional(),
      unit: z.enum(["PIECE", "KG"]),
      sellingRate: money,
      purchaseRate: money,
      active: z.boolean(),
      reason: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("setCustomerRate"),
      customerId: id,
      productId: id,
      rate: money,
      validFrom: date,
      validTo: date.optional(),
      reason: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("saveOrder"),
      id: id.optional(),
      version: version.optional(),
      customerId: id,
      addressId: id,
      deliveryDate: date,
      notes: note,
      reason: text,
      items: z.array(orderLine).min(1).max(50),
    })
    .strict(),
  z.object({ type: z.literal("confirmOrder"), id, version }).strict(),
  z.object({ type: z.literal("reserveOrder"), id, version }).strict(),
  z
    .object({ type: z.literal("cancelOrder"), id, version, reason: text })
    .strict(),
  z
    .object({
      type: z.literal("savePurchase"),
      id: id.optional(),
      version: version.optional(),
      supplierId: id,
      supplierReference: text,
      purchaseDate: date,
      notes: note,
      reason: text,
      items: z.array(purchaseLine).min(1).max(50),
    })
    .strict(),
  z
    .object({
      type: z.literal("postReceipt"),
      purchaseItemId: id,
      quantity,
      expectedQuantity: quantity,
      lotReference: text,
      reason: note,
      measuredWeightKg: quantity.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("adjustStock"),
      productId: id,
      quantity,
      direction: z.enum(["IN", "OUT"]),
      kind: z.enum(["OPENING", "ADJUSTMENT", "DAMAGE", "WASTAGE", "MORTALITY"]),
      unitCost: money.optional(),
      reason: text,
      lotReference: text.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("createTrip"),
      vehicle: text,
      driverId: id,
      plannedDate: date,
    })
    .strict(),
  z
    .object({
      type: z.literal("planDispatch"),
      tripId: id,
      items: z
        .array(
          z
            .object({
              orderItemId: id,
              quantity,
              measuredWeightKg: quantity.optional(),
            })
            .strict(),
        )
        .min(1)
        .max(100),
    })
    .strict(),
  z.object({ type: z.literal("confirmDispatch"), id }).strict(),
  z.object({ type: z.literal("cancelDispatch"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("deliver"),
      dispatchItemId: id,
      delivered: quantity,
      returned: quantity,
      lost: quantity,
      unresolved: quantity,
      measuredWeightKg: quantity.optional(),
      acknowledgement: z.string().trim().max(200),
      notes: note,
      reason: note,
      capturedAt: z.iso.datetime().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal("receiveReturn"),
      outcome: z.enum(["SALEABLE", "DAMAGED"]).default("SALEABLE"),
      discrepancyId: id,
      reason: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("resolveShortage"),
      discrepancyId: id,
      outcome: z.enum(["RETURNED", "LOST"]),
      reason: text,
    })
    .strict(),
]);
export const envelopeSchema = z
  .object({ requestId: z.uuid(), command: commandSchema })
  .strict();
export type Command = z.infer<typeof commandSchema>;
export class TradingError extends Error {
  status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}
export function check(
  condition: unknown,
  message: string,
  status = 409,
): asserts condition {
  if (!condition) throw new TradingError(message, status);
}
