import { z } from "zod";
import { id, money, date } from "../trading/validation";
import { notes } from "../payments/validation";
const text = z.string().trim().min(5).max(2000);
export const closingCommands = [
  z.object({ type: z.literal("openClosing"), date }).strict(),
  z
    .object({
      type: z.literal("countClosingCash"),
      date,
      custodianId: id,
      counted: money,
      denominations: notes,
      evidence: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("closingAction"),
      date,
      expectedSequence: z.number().int().min(0),
      action: z.enum(["REVIEW", "CLOSED", "REOPENED"]),
      acknowledgeWarnings: z.boolean().default(false),
      reason: text,
      evidence: text,
    })
    .strict(),
  z
    .object({
      type: z.literal("resolveClosingCash"),
      countId: id,
      reason: text,
      evidence: text,
    })
    .strict(),
] as const;
export const closingCommand = z.discriminatedUnion("type", closingCommands);
export type ClosingCommand = z.infer<typeof closingCommand>;
export const closingRoles: Record<ClosingCommand["type"], readonly string[]> = {
  openClosing: ["OWNER", "ACCOUNTANT"],
  countClosingCash: ["OWNER", "ACCOUNTANT"],
  closingAction: ["OWNER", "ACCOUNTANT"],
  resolveClosingCash: ["OWNER"],
};
