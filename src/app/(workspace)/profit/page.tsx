import Link from "next/link";
import { Odometer } from "@/ui/odometer";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { profitForMonth } from "@/lib/book/queries";
import { inr, quantity, when } from "@/lib/format";
export const metadata = { title: "Profit & shrinkage" };
export const dynamic = "force-dynamic";

const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(m + "-01T00:00:00Z"),
  );
const shiftMonth = (m: string, by: number) => {
  const d = new Date(m + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};
const shortDay = (d: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(d + "T00:00:00Z"));
const pct = (v: string | null) =>
  v === null ? "—" : `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(2)}%`;

export default async function Profit({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  await requireUser("bookAdmin");
  const today = businessDate();
  const thisMonth = today.slice(0, 7);
  const sp = await searchParams;
  const month =
    sp.month &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) &&
    sp.month <= thisMonth
      ? sp.month
      : thisMonth;
  const p = await profitForMonth(month, today);
  const lostKg = Number(p.boughtKg) - Number(p.soldKg);
  const profit = Number(p.profit);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Profit &amp; shrinkage</h1>
      </header>
      <nav className="bk-month-nav" aria-label="Month">
        <Link href={`/profit?month=${shiftMonth(month, -1)}`}>‹ Previous</Link>
        <strong>{monthName(month)}</strong>
        {month < thisMonth ? (
          <Link href={`/profit?month=${shiftMonth(month, 1)}`}>Next ›</Link>
        ) : (
          <span aria-hidden="true" />
        )}
      </nav>
      {month === thisMonth && (
        <p className="muted">Up to today, {when(today)}.</p>
      )}

      {(() => {
        const parts = [
          ["Chicken bought", Number(p.purchases), "bought"],
          ["Driver trips", Number(p.driverExpenses), "trips"],
          ["Shop & other", Number(p.shopExpenses), "shop"],
          ["Salary", Number(p.salaries), "salary"],
        ] as const;
        const costs = parts.reduce((t, x) => t + x[1], 0);
        const base = Math.max(Number(p.sales), costs, 1);
        const pctOf = (v: number) => `${((v / base) * 100).toFixed(2)}%`;
        return (
          <section className={"pl-hero" + (profit < 0 ? " is-loss" : "")} aria-label="Result">
            <p className="pl-hero-label">
              {profit < 0 ? "Loss" : "Profit"} this month{" "}
              {p.to === today ? "so far" : ""}
            </p>
            <Odometer className="pl-hero-value" value={inr(Math.abs(profit))} />
            <div className="pl-bar" role="img" aria-label="Where the sales money went">
              {parts.map(([label, v, k]) =>
                v > 0 ? <span key={k} className={"pl-seg " + k} style={{ width: pctOf(v) }} title={label} /> : null,
              )}
              {profit > 0 && <span className="pl-seg profit" style={{ width: pctOf(profit) }} title="Profit" />}
            </div>
            <ul className="pl-legend">
              {parts.map(([label, v, k]) => (
                <li key={k}>
                  <i className={"pl-dot " + k} aria-hidden="true" />
                  {label} <strong>{inr(v)}</strong>
                </li>
              ))}
              <li>
                <i className="pl-dot profit" aria-hidden="true" />
                Sales <strong>{inr(p.sales)}</strong>
              </li>
            </ul>
          </section>
        );
      })()}

      <section className="bk-section" aria-labelledby="pl">
        <h2 id="pl">Profit and loss</h2>
        <dl className="bk-pl">
          <div>
            <dt>Sales to shops</dt>
            <dd>{inr(p.sales)}</dd>
          </div>
          <div>
            <dt>Chicken bought</dt>
            <dd>− {inr(p.purchases)}</dd>
          </div>
          <div>
            <dt>Driver trip expenses</dt>
            <dd>− {inr(p.driverExpenses)}</dd>
          </div>
          <div>
            <dt>Shop &amp; other expenses</dt>
            <dd>− {inr(p.shopExpenses)}</dd>
          </div>
          <div>
            <dt>Staff salary for the month</dt>
            <dd>− {inr(p.salaries)}</dd>
          </div>
          <div className={"bk-pl-total " + (profit < 0 ? "loss" : "gain")}>
            <dt>{profit < 0 ? "Loss" : "Profit"}</dt>
            <dd>{inr(Math.abs(profit))}</dd>
          </div>
        </dl>
        <p className="muted">
          Salary counts each person&apos;s monthly salary (this month: only the
          days so far), less absent-day cuts and amounts cut, plus bonuses,
          whether paid yet or not.
        </p>
      </section>

      <section className="bk-section" aria-labelledby="shrink">
        <h2 id="shrink">Shrinkage</h2>
        <div className="bk-stats">
          <div className="bk-stat">
            <span className="bk-stat-label">Bought</span>
            <span className="bk-stat-value">{quantity(p.boughtKg)} kg</span>
          </div>
          <div className="bk-stat">
            <span className="bk-stat-label">Sold</span>
            <span className="bk-stat-value">{quantity(p.soldKg)} kg</span>
          </div>
          <div className={"bk-stat " + (lostKg > 0 ? "warn" : "")}>
            <span className="bk-stat-label">
              {lostKg >= 0 ? "Weight lost" : "Sold more than bought"}
            </span>
            <span className="bk-stat-value">
              {quantity(String(Math.abs(Math.round(lostKg * 1000) / 1000)))} kg
            </span>
          </div>
          <div className="bk-stat accent">
            <span className="bk-stat-label">Shrinkage</span>
            <span className="bk-stat-value">{pct(p.shrinkage)}</span>
          </div>
        </div>
        <p className="muted">
          (kg sold − kg bought) ÷ kg bought × 100. Minus means weight was lost.
        </p>
        {p.days.length ? (
          <div className="bk-table-wrap">
            <table className="bk-day-table">
              <caption className="sr-only">Shrinkage by day</caption>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Bought kg</th>
                  <th scope="col">Sold kg</th>
                  <th scope="col">Shrink</th>
                </tr>
              </thead>
              <tbody>
                {p.days.map((d) => (
                  <tr key={d.date}>
                    <th scope="row">{shortDay(d.date)}</th>
                    <td>{quantity(d.boughtKg)}</td>
                    <td>{quantity(d.soldKg)}</td>
                    <td>{pct(d.shrinkage)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="bk-empty-box">
            No purchases or sales this month.{" "}
            <Link href="/buy">Add a purchase</Link>
          </p>
        )}
      </section>
    </div>
  );
}
