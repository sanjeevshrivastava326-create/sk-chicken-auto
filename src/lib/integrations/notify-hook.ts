import type { Prisma } from "@/generated/prisma/client";
import { enqueueNotification } from "./whatsapp/service";

// Called inside gateway posting transactions. It only writes a durable outbox row
// (deduplicated), so WhatsApp availability never affects payment posting.
export async function enqueueGatewayNotification(
  tx: Prisma.TransactionClient,
  kind: "PAYMENT_LINK" | "PAYMENT_CONFIRMED",
  ref: Record<string, string>,
) {
  if (kind === "PAYMENT_LINK") {
    const link = await tx.paymentLink.findUniqueOrThrow({
      where: { id: ref.linkId },
    });
    await enqueueNotification(
      tx,
      "PAYMENT_LINK",
      link.customerId,
      "PaymentLink",
      link.id,
      "PAYMENT_LINK:" + link.id,
    );
  } else {
    const p = await tx.payment.findUniqueOrThrow({
      where: { id: ref.paymentId },
    });
    await enqueueNotification(
      tx,
      "PAYMENT_CONFIRMATION",
      p.customerId,
      "Payment",
      p.id,
      "PAYMENT_CONFIRMATION:" + p.id,
    );
  }
}
