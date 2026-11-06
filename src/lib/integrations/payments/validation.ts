import { z } from "zod";
import { id, money, date } from "../../trading/validation";
const evidence = z.string().trim().min(5).max(2000);
export const gatewayCommand = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("createPaymentLink"),
      customerId: id,
      invoiceId: id.optional(),
      amount: money,
      acceptPartial: z.boolean().default(false),
      minPartial: money.optional(),
      expiresInDays: z.number().int().min(1).max(30).default(7),
      description: z.string().trim().min(3).max(500),
      bankAccountId: id,
    })
    .strict(),
  z
    .object({
      type: z.literal("cancelPaymentLink"),
      linkId: id,
      reason: z.string().trim().min(3).max(500),
    })
    .strict(),
  z
    .object({
      type: z.literal("refundGatewayPayment"),
      gatewayPaymentId: id,
      amount: money,
      reason: z.string().trim().min(3).max(500),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("postGatewaySettlement"),
      date,
      providerSettlementId: z.string().trim().min(3).max(100),
      bankAccountId: id,
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("retryGatewayEvent"),
      eventId: id,
    })
    .strict(),
]);
export type GatewayCommand = z.infer<typeof gatewayCommand>;
export const gatewayEnvelope = z
  .object({ requestId: z.uuid(), command: gatewayCommand })
  .strict();
// Refunds remain Owner-only, matching the Phase 3B refund rule.
export const gatewayRoles: Record<GatewayCommand["type"], string[]> = {
  createPaymentLink: ["OWNER", "ACCOUNTANT"],
  cancelPaymentLink: ["OWNER", "ACCOUNTANT"],
  refundGatewayPayment: ["OWNER"],
  postGatewaySettlement: ["OWNER", "ACCOUNTANT"],
  retryGatewayEvent: ["OWNER", "ACCOUNTANT"],
};
