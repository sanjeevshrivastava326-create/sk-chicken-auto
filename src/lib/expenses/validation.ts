import { z } from "zod";
import { id, money, date } from "../trading/validation";
import { notes } from "../payments/validation";
const text = z.string().trim().min(1).max(2000),
  evidence = text.min(5);
const draft = {
  reference: text.max(100),
  categoryId: id,
  date,
  incurredAt: z.iso.datetime(),
  description: text,
  amount: money,
  source: z.enum(["CASH", "BANK", "PERSONAL"]),
  paidById: id,
  bankAccountId: id.optional(),
  tripId: id.optional(),
  vehicle: text.max(40).optional(),
  supplierId: id.optional(),
  evidence,
};
export const expenseCommands = [
  z
    .object({
      type: z.literal("expenseCategory"),
      code: text.max(40),
      name: text.max(100),
      ownerAbove: money,
      active: z.boolean(),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("draftExpense"),
      id: id.optional(),
      expectedVersion: z.number().int().min(1).optional(),
      ...draft,
    })
    .strict(),
  z
    .object({
      type: z.literal("expenseAction"),
      id,
      expectedSequence: z.number().int().min(0),
      action: z.enum(["SUBMITTED", "APPROVED", "REJECTED", "POSTED"]),
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("expenseAttachment"),
      expenseId: id,
      filename: text.max(120).regex(/^[a-zA-Z0-9_. -]+$/),
      mime: z.enum(["image/png", "image/jpeg", "application/pdf"]),
      data: z.string().min(4).max(700000),
    })
    .strict(),
  z
    .object({
      type: z.literal("reimburseExpense"),
      expenseId: id,
      amount: money,
      custodianId: id.optional(),
      bankAccountId: id.optional(),
      reference: text.max(100),
      denominations: notes.default([]),
      date,
      reason: text,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("paySupplier"),
      supplierId: id,
      amount: money,
      custodianId: id.optional(),
      bankAccountId: id.optional(),
      reference: text.max(100),
      denominations: notes.default([]),
      date,
      reason: text,
      evidence,
    })
    .strict(),
] as const;
export const expenseCommand = z.discriminatedUnion("type", expenseCommands);
export type ExpenseCommand = z.infer<typeof expenseCommand>;
export const expenseRoles: Record<ExpenseCommand["type"], readonly string[]> = {
  expenseCategory: ["OWNER"],
  draftExpense: ["OWNER", "ACCOUNTANT", "DRIVER", "SALES"],
  expenseAction: ["OWNER", "ACCOUNTANT", "DRIVER", "SALES"],
  expenseAttachment: ["OWNER", "ACCOUNTANT", "DRIVER", "SALES"],
  reimburseExpense: ["OWNER", "ACCOUNTANT"],
  paySupplier: ["OWNER", "ACCOUNTANT"],
};
