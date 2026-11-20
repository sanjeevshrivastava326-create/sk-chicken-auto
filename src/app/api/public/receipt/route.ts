import { readDocumentToken } from "@/lib/integrations/documents";
import { allow } from "@/lib/integrations/rate-limit";
import { db } from "@/lib/db";

// The shop confirms a delivery receipt from the link in its WhatsApp message.
// The signed token names exactly one receipt and allows only this.
export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "direct";
  if (!allow("public-receipt:" + ip, 20))
    return Response.json(
      { error: "Too many tries; wait a minute" },
      { status: 429 },
    );
  const body = (await request.json().catch(() => ({}))) as { token?: unknown };
  const t = readDocumentToken(typeof body.token === "string" ? body.token : "");
  if (!t || t.kind !== "rcpt")
    return Response.json({ error: "Link invalid or expired" }, { status: 404 });
  const n =
    await db.$executeRaw`UPDATE "DeliveryReceipt" SET "confirmedAt"=now(),"confirmedVia"='LINK'
    WHERE id=${t.id} AND "confirmedAt" IS NULL AND "cancelledAt" IS NULL`;
  const r = await db.deliveryReceipt.findUnique({
    where: { id: t.id },
    select: { confirmedAt: true, cancelledAt: true },
  });
  if (!r || r.cancelledAt)
    return Response.json(
      { error: "This receipt was cancelled" },
      { status: 409 },
    );
  return Response.json({ confirmed: true, already: n === 0 });
}
