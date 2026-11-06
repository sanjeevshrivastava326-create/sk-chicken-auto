import { z } from "zod";
import { id, money, date } from "../trading/validation";
const text = z.string().trim().min(1).max(2000),
  evidence = z.string().trim().min(5).max(2000);
export const notes = z
  .array(
    z
      .object({ value: money, count: z.number().int().min(0).max(9999999) })
      .strict(),
  )
  .max(30);
export const paymentCommands = [
  z
    .object({
      type: z.literal("configureBank"),
      label: text,
      reference: z.string().trim().min(3).max(100),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("configureDenomination"),
      value: money,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("recordPayment"),
      customerId: id,
      reference: z.string().trim().min(3).max(80),
      date,
      evidence,
      legs: z
        .array(
          z
            .object({
              method: z.enum(["CASH", "UPI", "BANK", "GATEWAY"]),
              amount: money,
              bankAccountId: id.optional(),
              externalReference: z.string().trim().min(3).max(100).optional(),
              denominations: notes.default([]),
            })
            .strict(),
        )
        .min(1)
        .max(10),
    })
    .strict(),
  z
    .object({
      type: z.literal("verifyPayment"),
      id,
      status: z.enum(["VERIFIED", "REJECTED"]),
      date,
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("allocatePayment"),
      paymentId: id,
      date,
      reason: text,
      evidence,
      allocations: z
        .array(z.object({ invoiceId: id, amount: money }).strict())
        .min(1)
        .max(50),
    })
    .strict(),
  z
    .object({
      type: z.literal("refundPayment"),
      paymentId: id,
      amount: money,
      date,
      custodianId: id.optional(),
      bankAccountId: id.optional(),
      reference: z.string().trim().min(3).max(100),
      denominations: notes.default([]),
      reason: text,
      evidence,
    })
    .strict(),

  z
    .object({
      type: z.literal("submitCashTransfer"),
      kind: z.enum(["HANDOVER", "DEPOSIT"]),
      toId: id.optional(),
      bankAccountId: id.optional(),
      declared: money,
      denominations: notes,
      date,
      reference: z.string().trim().min(3).max(100),
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("reviewCashTransfer"),
      id,
      expectedSequence: z.number().int().min(0),
      decision: z.enum(["COUNT", "APPROVE", "REJECT", "CANCEL"]),
      counted: money.optional(),
      denominations: notes.default([]),
      date,
      reason: text,
      evidence,
    })
    .strict(),
] as const;
export const paymentCommand = z.discriminatedUnion("type", paymentCommands);
export type PaymentCommand = z.infer<typeof paymentCommand>;
export const paymentRoles: Record<PaymentCommand["type"], readonly string[]> = {
  submitCashTransfer: ["OWNER", "ACCOUNTANT", "SALES", "DRIVER"],
  reviewCashTransfer: ["OWNER", "ACCOUNTANT", "SALES", "DRIVER"],
  configureBank: ["OWNER"],
  configureDenomination: ["OWNER"],
  recordPayment: ["OWNER", "ACCOUNTANT", "SALES", "DRIVER"],
  verifyPayment: ["OWNER", "ACCOUNTANT"],
  allocatePayment: ["OWNER", "ACCOUNTANT", "SALES", "DRIVER"],
  refundPayment: ["OWNER"],
};
