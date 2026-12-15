import Link from "next/link";
import { businessDate } from "@/lib/trading/math";
import { getSettings, partyBill, weekOf } from "@/lib/book/queries";
import { waNumber } from "@/lib/book/share";
import { inr, when } from "@/lib/format";
import { BillShare, type Bill } from "./bill-share";

const isDay = (s?: string) =>
  !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** The dates a bill covers: from the URL, else this week (Monday to Sunday). */
export function billRange(sp: { from?: string; to?: string; week?: string }) {
  const today = businessDate();
  if (isDay(sp.from) && isDay(sp.to) && sp.from! <= sp.to!) {
    const days = (Date.parse(sp.to!) - Date.parse(sp.from!)) / 86400000;
    if (days <= 92) return { from: sp.from!, to: sp.to! };
  }
  return weekOf(today, sp.week === "last" ? -1 : 0);
}

const wd = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { weekday: "short", timeZone: "UTC" }).format(
    new Date(iso.slice(0, 10) + "T00:00:00Z"),
  );
const short = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso + "T00:00:00Z"));

// One bill for a shop or a trader over a week (or any dates): what was
// delivered, what was paid, and the balance, sent as one picture.
export async function PartyBillView({
  base,
  party,
  phone,
  customerIds,
  from,
  to,
  showShop,
}: {
  /** Page path, for the week links. */
  base: string;
  party: string;
  phone: string;
  customerIds: string[];
  from: string;
  to: string;
  showShop: boolean;
}) {
  const [b, settings] = await Promise.all([
    partyBill(customerIds, from, to),
    getSettings(),
  ]);
  const today = businessDate();
  const thisWeek = weekOf(today);
  const lastWeek = weekOf(today, -1);
  const isThis = from === thisWeek.from && to === thisWeek.to;
  const isLast = from === lastWeek.from && to === lastWeek.to;
  const bill: Bill = {
    number: `${from}-to-${to}`,
    title: "Statement",
    business: settings.businessName,
    tagline: settings.tagline,
    terms: settings.paymentTerms,
    address: settings.address,
    phone: settings.phone,
    billDate: to < today ? to : today,
    party,
    period: { from, to },
    shopColumn: showShop,
    lines: b.lines.map((l) => ({
      date: l.date,
      shop: showShop ? l.shop : undefined,
      birds: l.birds,
      kg: l.kg,
      rate: l.rate,
      amount: l.amount,
    })),
    previous: b.previous,
    payments: b.payments,
    total: b.total,
    upiId: settings.upiId,
    phoneTo: waNumber(phone),
  };
  return (
    <>
      <nav className="segmented" aria-label="Bill dates">
        <Link href={`${base}`} aria-current={isThis ? "true" : undefined}>
          This week
        </Link>
        <Link
          href={`${base}?week=last`}
          aria-current={isLast ? "true" : undefined}
        >
          Last week
        </Link>
      </nav>
      <form className="bk-form bk-bill-range" action={base}>
        <div className="bk-grid2">
          <label>
            From
            <input type="date" name="from" defaultValue={from} />
          </label>
          <label>
            To
            <input type="date" name="to" defaultValue={to} />
          </label>
        </div>
        <button className="bk-save">Show these dates</button>
      </form>

      <section className="bk-stats" aria-label="Bill summary">
        <div className="bk-stat">
          <span className="bk-stat-label">Before {short(from)}</span>
          <span className="bk-stat-value">{inr(b.previous)}</span>
          <span className="bk-stat-foot">old balance</span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Taken (chicken)</span>
          <span className="bk-stat-value">{inr(b.charged)}</span>
          <span className="bk-stat-foot">
            {b.lines.length} receipt{b.lines.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Paid</span>
          <span className="bk-stat-value">{inr(b.received)}</span>
        </div>
        <div className={"bk-stat " + (Number(b.total) > 0 ? "warn" : "")}>
          <span className="bk-stat-label">
            {Number(b.total) < 0 ? "Advance" : "Balance"} on {short(to)}
          </span>
          <span className="bk-stat-value">{inr(Math.abs(Number(b.total)))}</span>
        </div>
      </section>

      <section className="bk-share-card" aria-label="Send bill">
        <p>
          <strong>
            {party}: statement for {short(from)} – {short(to)}
          </strong>
        </p>
        <BillShare bill={bill} />
      </section>

      <section className="bk-section" aria-labelledby="bill-lines">
        <h2 id="bill-lines">Chicken taken</h2>
        {b.lines.length ? (
          <ul className="bk-rows">
            {b.lines.map((l) => (
              <li key={l.id}>
                <Link href={`/receipts/${l.id}`} className="bk-row link">
                  <div className="bk-row-main">
                    <strong>{showShop ? l.shop : `Receipt ${l.number}`}</strong>
                    <small>
                      {wd(l.date)} {when(l.date)} · {Number(l.kg)} kg × ₹{l.rate}
                      {l.birds ? ` · ${l.birds} birds` : ""}
                      {showShop && ` · ${l.number}`}
                    </small>
                  </div>
                  <div className="bk-row-side">
                    <span className="bk-amount">{inr(l.amount)}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">
            No chicken taken from {short(from)} to {short(to)}. Pick &ldquo;Last
            week&rdquo; above for the week before.
          </p>
        )}
        {b.payments.length > 0 && (
          <>
            <h2>Money paid</h2>
            <ul className="bk-rows">
              {b.payments.map((p) => (
                <li key={p.date + p.label} className="bk-row">
                  <div className="bk-row-main">
                    <strong>{p.label === "UPI" ? "UPI" : "Cash"}</strong>
                    <small>{when(p.date)}</small>
                  </div>
                  <div className="bk-row-side">
                    <span className="bk-pay">Paid {inr(p.amount)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
