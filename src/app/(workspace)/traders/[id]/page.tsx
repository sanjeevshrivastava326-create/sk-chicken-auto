import Link from "next/link";
import { Haptic } from "@/ui/haptic";
import { notFound } from "next/navigation";
import { CircleCheck, CirclePlus, FileText, Phone, ReceiptText } from "lucide-react";
import { requireUser } from "@/lib/session";
import {
  getSettings,
  listShops,
  listTraderPayments,
  listTraderReceipts,
  listTraders,
} from "@/lib/book/queries";
import { CancelControl } from "@/components/book/forms";
import { EditLink, EditingNote } from "@/components/book/edit-link";
import { ShareWhatsApp } from "@/components/book/share-whatsapp";
import { paymentMessage, reminderMessage, waNumber } from "@/lib/book/share";
import { count, inr, when, dueLabel } from "@/lib/format";
import {
  RemoveFromTrader,
  TraderCollectForm,
  TraderForm,
  TraderShopPicker,
} from "@/components/book/trader-forms";
export const metadata = { title: "Trader" };
export const dynamic = "force-dynamic";

export default async function TraderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string; editPay?: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [trader] = await listTraders({ id });
  if (!trader) notFound();
  const [all, settings, receipts, payments] = await Promise.all([
    listShops(),
    getSettings(),
    listTraderReceipts(id),
    listTraderPayments(id),
  ]);
  const sp = await searchParams;
  const editPay = payments.find((p) => p.id === sp.editPay && !p.batch);
  const shopName = new Map(all.map((s) => [s.id, s.name]));
  const mine = all.filter((s) => s.traderId === id);
  const others = all.filter((s) => s.traderId !== id && s.active);
  const paid = sp.paid;
  // The payment just saved (one per shop when shared), to send to him.
  const paidNumbers = new Set((paid ?? "").split(",").filter(Boolean));
  const justPaid = payments.filter((p) => paidNumbers.has(p.number));
  const due = Number(trader.due);
  const wa = waNumber(trader.whatsapp || trader.mobile);
  return (
    <div className="bk-page">
      {paid && (
        <div className="bk-saved" role="status">
          <Haptic />
          <CircleCheck aria-hidden="true" />
          <div>
            <strong>Payment saved</strong>
            <span>Send him the payment receipt on WhatsApp.</span>
          </div>
        </div>
      )}
      {justPaid.length > 0 && (
        <section className="bk-share-card" aria-label="Send payment receipt">
          <ShareWhatsApp
            phone={wa}
            label="Share payment on WhatsApp"
            text={paymentMessage(
              {
                number: justPaid.map((p) => p.number).join(", "),
                date: justPaid[0].date,
                shop: trader.name,
                cash: justPaid.reduce((a, p) => a + Number(p.cash), 0).toFixed(2),
                upi: justPaid.reduce((a, p) => a + Number(p.upi), 0).toFixed(2),
              },
              trader.due,
              settings,
            )}
          />
        </section>
      )}
      <header className="bk-title-row">
        <div>
          <h1>{trader.name}</h1>
          <p className="muted">
            Trader · {count(mine.length, "shop")}
            {trader.weeklyBill && " · weekly bill"}
            {!trader.active && " · inactive"}
          </p>
        </div>
        <div className="action-row">
          <a className="button" href={`tel:${trader.mobile}`}>
            <Phone size={16} aria-hidden="true" /> Call
          </a>
          <a className="button" href="#t-edit">
            Edit / old due
          </a>
        </div>
      </header>

      <section className="bk-stats" aria-label="Trader summary">
        <div className={"bk-stat " + (due > 0 ? "warn" : "")}>
          <span className="bk-stat-label">
            {Number(trader.due) < 0 ? "Advance" : "Due now"}
          </span>
          <span className="bk-stat-value">{inr(Math.abs(Number(trader.due)))}</span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Old due</span>
          <span className="bk-stat-value">{inr(trader.openingDue)}</span>
          <a className="bk-stat-foot" href="#t-edit">
            Change
          </a>
        </div>
      </section>

      <nav className="bk-actions" aria-label="Trader actions">
        <Link
          href={`/traders/${id}/receipts/new`}
          className="bk-action primary-action"
        >
          <ReceiptText aria-hidden="true" />
          <span>New trader receipt</span>
        </Link>
        <Link href={`/traders/${id}/bill`} className="bk-action">
          <FileText aria-hidden="true" />
          <span>Bill for dates</span>
        </Link>
        <Link href="#collect" className="bk-action">
          <CirclePlus aria-hidden="true" />
          <span>Receive payment</span>
        </Link>
      </nav>

      {due > 0 && (
        <section className="bk-share-card" aria-label="Remind trader">
          <p>
            <strong>
              Remind {trader.name} to pay {inr(trader.due)}
            </strong>
          </p>
          <ShareWhatsApp
            phone={wa}
            label="Send due reminder"
            text={reminderMessage(trader, trader.due, null, settings)}
          />
        </section>
      )}

      <section className="bk-section" aria-labelledby="t-receipts">
        <h2 id="t-receipts">Trader receipts</h2>
        {receipts.length ? (
          <ul className="bk-rows">
            {receipts.slice(0, 30).map((r) => (
              <li key={r.batch}>
                <Link
                  href={`/traders/${id}/receipts/${r.batch}`}
                  className="bk-row link"
                >
                  <div className="bk-row-main">
                    <strong>Bill no. {r.batch}</strong>
                    <small>
                      {when(r.date)} · {count(r.lines, "shop")} ·{" "}
                      {Number(r.kg)} kg
                      {Number(r.received) > 0 && ` · received ${inr(r.received)}`}
                    </small>
                  </div>
                  <div className="bk-row-side">
                    <span className="bk-amount">{inr(r.amount)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">
            No trader receipts yet. Use <strong>New trader receipt</strong> when
            he takes chicken for shops you don&apos;t deliver to yourself.
          </p>
        )}
      </section>

      <section className="bk-section" aria-labelledby="t-shops">
        <h2 id="t-shops">His shops</h2>
        {mine.length ? (
          <ul className="bk-rows">
            {mine.map((s) => (
              <li key={s.id} className="bk-row">
                <div className="bk-row-main">
                  <strong>
                    <Link href={`/shops/${s.id}`}>{s.name}</Link>
                  </strong>
                  <small>
                    {s.rate ? `₹${s.rate}/kg` : "No rate"}
                    {s.lastDelivery && ` · last delivery ${when(s.lastDelivery)}`}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span
                    className={"bk-amount" + (Number(s.due) > 0 ? " due" : "")}
                  >
                    {dueLabel(s.due)}
                  </span>
                  <Link
                    href={`/receipts/new?shop=${s.id}`}
                    className="bk-link-button"
                  >
                    New receipt
                  </Link>
                  <RemoveFromTrader shopId={s.id} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No shops under this trader yet.</p>
        )}
      </section>

      <section className="bk-section bk-card" aria-labelledby="t-add">
        <h2 id="t-add">Add a shop to {trader.name}</h2>
        <TraderShopPicker
          traderId={id}
          shops={others.map((s) => ({ id: s.id, name: s.name, trader: s.trader }))}
        />
        <Link className="button" href={`/shops?new=1&trader=${id}`}>
          Add a new shop for him
        </Link>
      </section>

      <section className="bk-section bk-card" id="collect" aria-labelledby="t-pay">
        <h2 id="t-pay">
          {editPay
            ? `Edit payment ${editPay.number}`
            : `Receive payment from ${trader.name}`}
        </h2>
        {editPay && (
          <EditingNote what="payment" back={`/traders/${id}#t-payments`} />
        )}
        {due > 0 || editPay ? (
          <TraderCollectForm
            key={editPay?.id ?? "new"}
            traderId={id}
            due={due}
            edit={editPay}
          />
        ) : (
          <p className="muted">Nothing due.</p>
        )}
      </section>

      <section className="bk-section" id="t-payments" aria-labelledby="t-paid">
        <h2 id="t-paid">Payments received</h2>
        {payments.length ? (
          <ul className="bk-rows">
            {payments.slice(0, 50).map((p) => (
              <li key={p.id} className="bk-row">
                <div className="bk-row-main">
                  <strong>Payment {p.number}</strong>
                  <small>
                    {when(p.date)}
                    {Number(p.cash) > 0 && ` · cash ${inr(p.cash)}`}
                    {Number(p.upi) > 0 && ` · UPI ${inr(p.upi)}`}
                    {shopName.has(p.customerId) && ` · ${shopName.get(p.customerId)}`}
                    {p.batch && ` · with bill no. ${p.batch}`}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className="bk-pay">
                    Paid {inr(Number(p.cash) + Number(p.upi))}
                  </span>
                  {p.batch ? (
                    <Link
                      className="bk-link-button"
                      href={`/traders/${id}/receipts/${p.batch}`}
                    >
                      Open bill
                    </Link>
                  ) : (
                    <>
                      <EditLink href={`/traders/${id}?editPay=${p.id}#collect`} />
                      <CancelControl type="cancelDuePayment" id={p.id} what="payment" />
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No payments yet.</p>
        )}
      </section>

      <section className="bk-section bk-card" aria-labelledby="t-edit">
        <h2 id="t-edit">Trader details and old due</h2>
        <TraderForm
          initial={{
            id,
            name: trader.name,
            mobile: trader.mobile,
            whatsapp: trader.whatsapp ?? "",
            weeklyBill: trader.weeklyBill,
            active: trader.active,
            openingDue: Number(trader.openingDue) > 0 ? trader.openingDue : "",
          }}
        />
      </section>
    </div>
  );
}
