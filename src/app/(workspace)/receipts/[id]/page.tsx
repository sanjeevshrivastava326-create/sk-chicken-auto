import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleCheck, CirclePlus, MessageCircle } from "lucide-react";
import { requireUser } from "@/lib/session";
import {
  getSettings,
  isAdmin,
  listReceipts,
  shopDue,
} from "@/lib/book/queries";
import { ReceiptBrand, ReceiptFooter } from "@/components/book/receipt-brand";
import { PAYMENT_LABEL, paymentMode } from "@/lib/book/math";
import { inr, quantity, when } from "@/lib/format";
import { ReceiptStatus } from "@/components/book/lists";
import { CancelControl, ConfirmByShop } from "@/components/book/forms";
import { ShareWhatsApp } from "@/components/book/share-whatsapp";
import { receiptMessage, waNumber } from "@/lib/book/share";
import { documentUrl } from "@/lib/integrations/documents";
import { messagingEnabled } from "@/lib/integrations/whatsapp/config";
import { db } from "@/lib/db";
export const metadata = { title: "Receipt" };
export const dynamic = "force-dynamic";

const WA: Record<string, string> = {
  QUEUED: "Queued to send",
  SENDING: "Sending",
  SENT: "Sent",
  DELIVERED: "Delivered",
  READ: "Read by shop",
  RETRY: "Will retry",
  FAILED: "Failed to send",
  DEAD: "Failed to send",
  SKIPPED: "Not sent",
  UNKNOWN: "Unknown",
};

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const user = await requireUser("book");
  const { id } = await params;
  const [r] = await listReceipts(user, { id, limit: 1 });
  if (!r) notFound();
  const saved = !!(await searchParams).saved;
  const [due, settings, shop] = await Promise.all([
    shopDue(r.customerId),
    getSettings(),
    db.customer.findUnique({
      where: { id: r.customerId },
      select: { mobile: true, whatsapp: true },
    }),
  ]);
  const auto = messagingEnabled();
  const shareText = receiptMessage(
    r,
    due.toFixed(2),
    documentUrl("rcpt", r.id),
    settings,
  );
  const shopPhone = waNumber(shop?.whatsapp || shop?.mobile);
  const mode = paymentMode(r.amount, r.cash, r.upi);
  return (
    <div className="bk-page narrow">
      {saved && (
        <div className="bk-saved" role="status">
          <CircleCheck aria-hidden="true" />
          <div>
            <strong>Receipt {r.number} saved</strong>
            <span>
              {auto
                ? "The shop gets it on WhatsApp and can confirm it there."
                : "Now send it to the shop on WhatsApp."}
            </span>
          </div>
        </div>
      )}
      {!r.cancelledAt && (
        <section className="bk-share-card" aria-label="Send to the shop">
          <p>
            <strong>Send this receipt to {r.shop}</strong>
            <br />
            <small className="muted">
              Opens your WhatsApp with the message ready. Check it and tap Send.
            </small>
          </p>
          <ShareWhatsApp phone={shopPhone} text={shareText} />
        </section>
      )}
      <article
        className="bk-receipt"
        data-rc={settings.theme}
        aria-labelledby="rc-title"
      >
        <ReceiptBrand s={settings} />
        <header>
          <div>
            <p className="eyebrow">Delivery receipt</p>
            <h1 id="rc-title">{r.number}</h1>
          </div>
          <ReceiptStatus r={r} />
        </header>
        <dl className="bk-receipt-meta">
          <div>
            <dt>Shop</dt>
            <dd>
              {isAdmin(user.role) ? (
                <Link href={`/shops/${r.customerId}`}>{r.shop}</Link>
              ) : (
                r.shop
              )}
            </dd>
          </div>
          <div>
            <dt>Date</dt>
            <dd>
              {new Intl.DateTimeFormat("en-CA", {
                timeZone: "Asia/Kolkata",
              }).format(new Date(r.createdAt)) === r.date
                ? when(r.createdAt)
                : when(r.date)}
            </dd>
          </div>
          <div>
            <dt>Driver</dt>
            <dd>{r.driver}</dd>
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
              <th scope="col">Kg</th>
              <th scope="col">Rate</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Chicken</td>
              <td>{quantity(r.kg)}</td>
              <td>
                ₹{r.rate}
                {r.shopRate && Number(r.shopRate) !== Number(r.rate) && (
                  <small className="bk-flag"> (shop rate ₹{r.shopRate})</small>
                )}
              </td>
              <td>{inr(r.amount)}</td>
            </tr>
          </tbody>
        </table>
        <dl className="bk-sum wide">
          <div>
            <dt>Payment</dt>
            <dd>{PAYMENT_LABEL[mode]}</dd>
          </div>
          <div>
            <dt>Cash</dt>
            <dd>{inr(r.cash)}</dd>
          </div>
          <div>
            <dt>UPI{r.upiRef && ` (${r.upiRef})`}</dt>
            <dd>{inr(r.upi)}</dd>
          </div>
          <div className={Number(r.due) > 0 ? "warn" : ""}>
            <dt>On credit</dt>
            <dd>{inr(r.due)}</dd>
          </div>
        </dl>
        <p className="bk-shop-due">
          Shop&apos;s total due now: <strong>{inr(due)}</strong>
        </p>
        {r.paperSigned ? (
          <div className="bk-signature">
            <p className="bk-paper">
              Signed on the paper receipt by {r.signedBy}
            </p>
            {r.hasPaperPhoto && (
              <a
                href={`/api/book/image?kind=paper&id=${r.id}`}
                target="_blank"
                rel="noreferrer"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/book/image?kind=paper&id=${r.id}`}
                  alt="Photo of the paper receipt"
                />
              </a>
            )}
          </div>
        ) : (
          <figure className="bk-signature">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/book/image?kind=signature&id=${r.id}`}
              alt={`Signature of ${r.signedBy}`}
            />
            <figcaption>Signed by {r.signedBy}</figcaption>
          </figure>
        )}
        {r.enteredBy && (
          <p className="muted bk-entered">Entered by {r.enteredBy}</p>
        )}
        {r.note && <p className="muted">Note: {r.note}</p>}
        {(auto || r.confirmedAt) && (
          <p className="bk-wa">
            <MessageCircle size={15} aria-hidden="true" />
            {auto &&
              ` WhatsApp: ${
                r.whatsapp
                  ? (WA[r.whatsapp] ?? r.whatsapp)
                  : "Not sent (shop has not agreed to WhatsApp, or WhatsApp is off)"
              }`}
            {r.confirmedAt &&
              `${auto ? " · " : " "}Shop confirmed ${when(r.confirmedAt)} (${r.confirmedVia === "WHATSAPP" ? "WhatsApp reply" : r.confirmedVia === "OWNER" ? "marked by owner" : "receipt link"})`}
          </p>
        )}
        {r.cancelledAt ? (
          <p className="form-error">
            Cancelled {when(r.cancelledAt)}: {r.cancelReason}
          </p>
        ) : (
          <ReceiptFooter
            s={settings}
            due={Number(due)}
            note={`${r.shop} due ${r.number}`}
          />
        )}
      </article>
      <div className="action-row bk-after">
        <Link href="/receipts/new" className="button primary">
          <CirclePlus size={17} aria-hidden="true" /> Next receipt
        </Link>
        <Link href="/today" className="button">
          Back to today
        </Link>
        {isAdmin(user.role) && !r.cancelledAt && !r.confirmedAt && (
          <ConfirmByShop id={r.id} />
        )}
        {isAdmin(user.role) && !r.cancelledAt && (
          <CancelControl type="cancelReceipt" id={r.id} what="receipt" />
        )}
      </div>
    </div>
  );
}
