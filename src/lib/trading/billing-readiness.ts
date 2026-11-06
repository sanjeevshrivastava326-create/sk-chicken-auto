import { Prisma } from "@/generated/prisma/client";
import { check } from "./validation";
export type DeliveryReadiness = {
  deliveryId: string;
  recordedDelivered: Prisma.Decimal;
  ledgerDelivered: Prisma.Decimal;
  authoritativeDelivered: Prisma.Decimal | null;
  exceptionCount: number;
  quarantined: boolean;
  invoiceReady: boolean;
};
/** Phase 3 must call inside its posting transaction; never trust a client readiness flag. */
export async function requireInvoiceReadyDelivery(
  tx: Prisma.TransactionClient,
  deliveryId: string,
) {
  // Serialize with trading/review writes, including future invoice posting callers.
  await tx.$executeRaw`UPDATE "TradingLock" SET revision=revision+1 WHERE id='trading'`;
  const [row] = await tx.$queryRaw<
    DeliveryReadiness[]
  >`SELECT * FROM "DeliveryBillingReadiness" WHERE "deliveryId"=${deliveryId}`;
  check(row, "Delivery not found", 404);
  check(
    row.invoiceReady && row.authoritativeDelivered !== null,
    "Delivery is not invoice-ready: integrity or custody review required",
  );
  return row;
}
export async function deliveryReadiness(
  tx: Prisma.TransactionClient,
  ids: string[],
) {
  if (!ids.length) return [];
  return tx.$queryRaw<DeliveryReadiness[]>(
    Prisma.sql`SELECT * FROM "DeliveryBillingReadiness" WHERE "deliveryId" IN (${Prisma.join(ids)})`,
  );
}
