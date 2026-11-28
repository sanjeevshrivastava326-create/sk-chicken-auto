import { notFound } from "next/navigation";
import { readDocumentToken } from "@/lib/integrations/documents";
import { db } from "@/lib/db";
import { getSettings, shopDue } from "@/lib/book/queries";
import { ReceiptBrand, ReceiptFooter } from "@/components/book/receipt-brand";
import { inr, quantity, when } from "@/lib/format";
import { ConfirmReceipt } from "@/components/book/confirm-receipt";
export const metadata = { title: "Delivery receipt" };
export const dynamic = "force-dynamic";

// Opened by the shop from the WhatsApp message. The signed token names one
// receipt; the page shows only that receipt and the shop's current due.
export default async function PublicReceipt({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const t = readDocumentToken(decodeURIComponent(token));
  if (!t || t.kind !== "rcpt") notFound();
  const r = await db.deliveryReceipt.findUnique({ where: { id: t.id } });
  if (!r) notFound();
  const [shop, driver, due, settings] = await Promise.all([
    db.customer.findUniqueOrThrow({
      where: { id: r.customerId },
      select: { name: true },
    }),
    db.user.findUniqueOrThrow({
      where: { id: r.driverId },
      select: { name: true },
    }),
    shopDue(r.customerId),
    getSettings(),
  ]);
  const owed = r.amount.minus(r.cash).minus(r.upi);
  return (
    <main className="bk-public">
      <article className="bk-receipt" data-rc={settings.theme}>
        <ReceiptBrand s={settings} />
        <header>
          <div>
            <p className="eyebrow">Delivery receipt</p>
            <h1>{r.number}</h1>
          </div>
        </header>
        <dl className="bk-receipt-meta">
          <div>
            <dt>Shop</dt>
            <dd>{shop.name}</dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>{when(r.createdAt.toISOString())}</dd>
          </div>
          <div>
            <dt>Driver</dt>
            <dd>{driver.name}</dd>
          </div>
          {r.vehicle && (
            <div>
              <dt>Vehicle</dt>
              <dd>{r.vehicle}</dd>
            </div>
          )}
        </dl>
        <table className="bk-receipt-lines">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Birds</th>
              <th scope="col">Kg</th>
              <th scope="col">Rate</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Chicken</td>
              <td>{r.birds ?? "—"}</td>
              <td>{quantity(r.kg.toString())}</td>
              <td>₹{r.rate.toFixed(2)}</td>
              <td>{inr(r.amount.toString())}</td>
            </tr>
          </tbody>
        </table>
        <dl className="bk-sum wide">
          <div>
            <dt>Cash</dt>
            <dd>{inr(r.cash.toString())}</dd>
          </div>
          <div>
            <dt>UPI</dt>
            <dd>{inr(r.upi.toString())}</dd>
          </div>
          <div className={owed.gt(0) ? "warn" : ""}>
            <dt>On credit</dt>
            <dd>{inr(owed.toString())}</dd>
          </div>
          <div>
            <dt>Your total due</dt>
            <dd>{inr(due.toString())}</dd>
          </div>
        </dl>
        {r.signature ? (
          <figure className="bk-signature">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={r.signature} alt={`Signature of ${r.signedBy}`} />
            <figcaption>Signed by {r.signedBy}</figcaption>
          </figure>
        ) : r.paperSigned ? (
          <p className="bk-paper">
            Signed on the paper receipt by {r.signedBy}
          </p>
        ) : null}
        {r.cancelledAt ? (
          <p className="form-error">
            This receipt was cancelled by {settings.businessName}.
          </p>
        ) : (
          <>
            <ConfirmReceipt
              token={decodeURIComponent(token)}
              confirmed={!!r.confirmedAt}
            />
            <ReceiptFooter
              s={settings}
              due={Number(due)}
              note={`${shop.name} due ${r.number}`}
            />
          </>
        )}
      </article>
      <p className="muted bk-public-foot">
        Something wrong? Reply to the WhatsApp message or call{" "}
        {settings.businessName}
        {settings.phone && ` on ${settings.phone}`}.
      </p>
    </main>
  );
}
