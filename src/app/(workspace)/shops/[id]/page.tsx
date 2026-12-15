import Link from "next/link";
import { Haptic } from "@/ui/haptic";
import { notFound } from "next/navigation";
import { CirclePlus, HandCoins, Phone, CircleCheck, FileText } from "lucide-react";
import { requireUser } from "@/lib/session";
import {
  getSettings,
  isAdmin,
  listTraders,
  shopStatement,
} from "@/lib/book/queries";
import { ShareWhatsApp } from "@/components/book/share-whatsapp";
import { paymentMessage, reminderMessage, waNumber } from "@/lib/book/share";
import { messagingEnabled } from "@/lib/integrations/whatsapp/config";
import { inr, when } from "@/lib/format";
import { EditLink } from "@/components/book/edit-link";
import { CancelControl, RateForm } from "@/components/book/forms";
import { EditShop } from "@/components/book/new-shop";
export const metadata = { title: "Shop" };
export const dynamic = "force-dynamic";

export default async function ShopPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string }>;
}) {
  const user = await requireUser("book");
  const admin = isAdmin(user.role);
  const st = await shopStatement((await params).id);
  if (!st) notFound();
  const { shop } = st;
  const paid = (await searchParams).paid;
  // Drivers see the latest 10 lines; the owner sees the full statement.
  const lines = admin ? st.lines : st.lines.slice(0, 10);
  const wa = waNumber(shop.whatsapp || shop.mobile);
  const settings = await getSettings();
  const auto = messagingEnabled();
  // The payment just saved (after Collect due), to share with the shop.
  const paidLine = paid
    ? st.lines.find((l) => l.kind === "PAYMENT" && l.number === paid)
    : undefined;
  const paidRow = paidLine
    ? st.payments.find((x) => x.id === paidLine.id)
    : undefined;
  return (
    <div className="bk-page">
      {paid && (
        <div className="bk-saved" role="status">
          <Haptic />
          <CircleCheck aria-hidden="true" />
          <div>
            <strong>Payment {paid} saved</strong>
            <span>
              {auto
                ? "The shop gets a payment receipt on WhatsApp."
                : "Send the shop a payment receipt on WhatsApp."}
            </span>
          </div>
        </div>
      )}
      {paidRow && (
        <section className="bk-share-card" aria-label="Send payment receipt">
          <ShareWhatsApp
            phone={wa}
            label="Share payment on WhatsApp"
            text={paymentMessage(
              { ...paidRow, shop: shop.name },
              shop.due,
              settings,
            )}
          />
        </section>
      )}
      <header className="bk-title-row">
        <div>
          <h1>{shop.name}</h1>
          <p className="muted">
            {shop.code}
            {auto &&
              (shop.whatsappConsent
                ? " · WhatsApp receipts on"
                : " · WhatsApp receipts off")}
            {!shop.active && " · deleted"}
            {shop.weeklyBill && " · pays weekly"}
          </p>
          {shop.traderId && (
            <p className="muted">
              Trader:{" "}
              <Link href={`/traders/${shop.traderId}`}>{shop.trader}</Link>
            </p>
          )}
        </div>
        <div className="action-row">
          <a className="button" href={`tel:${shop.mobile}`}>
            <Phone size={16} aria-hidden="true" /> Call
          </a>
        </div>
      </header>
      {admin && (
        <section className="bk-share-card" aria-label="WhatsApp this shop">
          {Number(shop.due) > 0 ? (
            <>
              <p>
                <strong>
                  Remind {shop.name} to pay {inr(shop.due)}
                </strong>
              </p>
              <ShareWhatsApp
                phone={wa}
                label="Send due reminder"
                text={reminderMessage(shop, shop.due, null, settings)}
              />
            </>
          ) : (
            <ShareWhatsApp
              phone={wa}
              label="Open WhatsApp chat"
              primary={false}
              text={`Namaste ${shop.name},`}
            />
          )}
        </section>
      )}
      <section className="bk-stats" aria-label="Shop summary">
        <div className={"bk-stat " + (Number(shop.due) > 0 ? "warn" : "")}>
          <span className="bk-stat-label">
            {Number(shop.due) < 0 ? "Advance" : "Due now"}
          </span>
          <span className="bk-stat-value">{inr(Math.abs(Number(shop.due)))}</span>
          {Number(shop.openingDue) > 0 && (
            <span className="bk-stat-foot">
              Includes old due {inr(shop.openingDue)}
            </span>
          )}
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Rate</span>
          <span className="bk-stat-value">
            {shop.rate ? `₹${shop.rate}` : "—"}
          </span>
          <span className="bk-stat-foot">per kg</span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Last delivery</span>
          <span className="bk-stat-value small">
            {shop.lastDelivery ? when(shop.lastDelivery) : "—"}
          </span>
        </div>
      </section>
      <nav className="bk-actions two" aria-label="Shop actions">
        <Link
          href={`/receipts/new?shop=${shop.id}`}
          className="bk-action primary-action"
        >
          <CirclePlus aria-hidden="true" />
          <span>New receipt</span>
        </Link>
        <Link href={`/collect?shop=${shop.id}`} className="bk-action">
          <HandCoins aria-hidden="true" />
          <span>Collect due</span>
        </Link>
        {admin && (
          <Link href={`/shops/${shop.id}/bill`} className="bk-action">
            <FileText aria-hidden="true" />
            <span>Weekly bill</span>
          </Link>
        )}
      </nav>

      <section className="bk-section" aria-labelledby="statement">
        <h2 id="statement">Statement</h2>
        {lines.length ? (
          <ul className="bk-rows">
            {lines.map((l) => (
              <li
                key={l.key}
                className={"bk-row" + (l.cancelled ? " is-cancelled" : "")}
              >
                <div className="bk-row-main">
                  <strong>
                    {l.kind === "RECEIPT" ? (
                      <Link href={`/receipts/${l.id}`}>Receipt {l.number}</Link>
                    ) : (
                      `Payment ${l.number}`
                    )}
                    {l.cancelled && " · cancelled"}
                  </strong>
                  <small>
                    {when(l.at)} · {l.detail}
                  </small>
                </div>
                <div className="bk-row-side">
                  {Number(l.charge) > 0 && (
                    <span className="bk-amount">{inr(l.charge)}</span>
                  )}
                  {Number(l.paid) > 0 && (
                    <span className="bk-pay">Paid {inr(l.paid)}</span>
                  )}
                  <span className="bk-pay">Balance {inr(l.balance)}</span>
                  {admin && l.kind === "PAYMENT" && !l.cancelled && (
                    <EditLink href={`/collect?edit=${l.id}`} />
                  )}
                  {admin && l.kind === "PAYMENT" && !l.cancelled && (
                    <CancelControl
                      type="cancelDuePayment"
                      id={l.id}
                      what="payment"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No receipts or payments yet.</p>
        )}
      </section>

      {admin && (
        <>
          <section className="bk-section bk-card" aria-labelledby="rate">
            <h2 id="rate">Change rate</h2>
            <p className="muted">
              New receipts for this shop will start with this rate.
            </p>
            <RateForm customerId={shop.id} current={shop.rate} />
          </section>
          <section className="bk-section bk-card" aria-labelledby="edit">
            <h2 id="edit">Shop details</h2>
            <EditShop
              initial={{
                id: shop.id,
                name: shop.name,
                mobile: shop.mobile,
                whatsapp: shop.whatsapp ?? "",
                address: shop.address,
                rate: shop.rate ?? "",
                openingDue: shop.openingDue,
                active: shop.active,
                whatsappConsent: shop.whatsappConsent,
                traderId: shop.traderId ?? "",
                weeklyBill: shop.weeklyBill,
              }}
              traders={(await listTraders()).filter(
                (t) => t.active || t.id === shop.traderId,
              )}
            />
          </section>
        </>
      )}
    </div>
  );
}
