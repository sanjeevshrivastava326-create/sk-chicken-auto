import { closingCommands, closingRoles } from "../closing/validation";
import { expenseCommands, expenseRoles } from "../expenses/validation";
import { paymentCommands, paymentRoles } from "../payments/validation";
import { z } from "zod";
import { id, money, quantity, date } from "../trading/validation";
const text = z.string().trim().min(1).max(2000);
const evidence = z.string().trim().min(5).max(2000);
const mode = z.enum(["GST_INTRA", "GST_INTER", "EXEMPT", "UNREGISTERED"]);
const rate = z.string().regex(/^\d{1,3}(\.\d{1,3})?$/);
const state = z.string().regex(/^\d{2}$/);
export const financialCommand = z.discriminatedUnion("type", [
  ...paymentCommands,
  ...expenseCommands,
  ...closingCommands,
  z
    .object({
      type: z.literal("configureBilling"),
      name: text,
      address: text,
      stateCode: state,
      gstin: z
        .string()
        .regex(/^(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])?$/)
        .transform((v) => v || undefined)
        .optional(),
      registered: z.boolean(),
      prefix: z.string().regex(/^[A-Z]{1,3}$/),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("configureTax"),
      productId: id,
      mode,
      hsn: z.string().max(8).default(""),
      cgst: rate,
      sgst: rate,
      igst: rate,
      cess: rate,
      stateTaxLabel: z.enum(["SGST", "UTGST"]),
      validFrom: date,
      validTo: date,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("draftInvoice"),
      customerId: id,
      profileId: id,
      date,
      dueDate: date,
      stateCode: state,
      mode,
      reason: text,
      items: z
        .array(
          z
            .object({
              deliveryId: id,
              taxId: id,
              quantity,
              discount: money.default("0"),
            })
            .strict(),
        )
        .min(1)
        .max(50),
    })
    .strict(),
  z.object({ type: z.literal("postInvoice"), id }).strict(),
  z.object({ type: z.literal("cancelInvoice"), id, reason: text }).strict(),
  z
    .object({
      type: z.literal("recogniseInventory"),
      lotId: id,
      date,
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("openingBalance"),
      customerId: id.optional(),
      supplierId: id.optional(),
      reference: z.string().trim().min(1).max(100),
      amount: money,
      side: z.enum(["DEBIT", "CREDIT"]),
      date,
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("creditInvoice"),
      invoiceId: id,
      net: money,
      date,
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("reverseJournal"),
      id,
      date,
      reason: text,
      evidence,
    })
    .strict(),
]);
export const financialEnvelope = z
  .object({ requestId: z.uuid(), command: financialCommand })
  .strict();
export type FinanceCommand = z.infer<typeof financialCommand>;
export const financeRoles: Record<FinanceCommand["type"], readonly string[]> = {
  ...paymentRoles,
  ...expenseRoles,
  ...closingRoles,
  configureBilling: ["OWNER"],
  configureTax: ["OWNER"],
  draftInvoice: ["OWNER", "ACCOUNTANT"],
  postInvoice: ["OWNER", "ACCOUNTANT"],
  cancelInvoice: ["OWNER", "ACCOUNTANT"],
  recogniseInventory: ["OWNER", "ACCOUNTANT"],
  openingBalance: ["OWNER"],
  creditInvoice: ["OWNER", "ACCOUNTANT"],
  reverseJournal: ["OWNER"],
};
