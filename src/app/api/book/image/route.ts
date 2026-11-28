import { currentUser } from "@/lib/session";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/book/queries";

// Signature and bill-photo images. Drivers can open only their own.
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorised", { status: 401 });
  const q = new URL(request.url).searchParams;
  const id = q.get("id") ?? "";
  let owner: string | undefined, data: string | null | undefined;
  if (q.get("kind") === "signature") {
    const r = await db.deliveryReceipt.findUnique({
      where: { id },
      select: { driverId: true, signature: true },
    });
    owner = r?.driverId;
    data = r?.signature;
  } else if (q.get("kind") === "paper") {
    const r = await db.deliveryReceipt.findUnique({
      where: { id },
      select: { driverId: true, paperPhoto: true },
    });
    owner = r?.driverId;
    data = r?.paperPhoto;
  } else if (q.get("kind") === "photo") {
    const e = await db.driverExpense.findUnique({
      where: { id },
      select: { driverId: true, photo: true },
    });
    owner = e?.driverId;
    data = e?.photo;
  } else if (q.get("kind") === "shop-expense") {
    // Shop expenses belong to the business: owner / accountant only.
    const e = await db.businessExpense.findUnique({
      where: { id },
      select: { photo: true },
    });
    data = e?.photo;
  }
  if (!data || (!isAdmin(user.role) && owner !== user.id))
    return new Response("Not found", { status: 404 });
  const m = data.match(/^data:(image\/(?:png|jpeg|webp));base64,(.*)$/s);
  if (!m) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(Buffer.from(m[2], "base64")), {
    headers: {
      "Content-Type": m[1],
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
