import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { hasLogin } from "@/lib/book/labels";
import { businessDate } from "@/lib/trading/math";
import { driverSummaries, listCash } from "@/lib/book/queries";
import { count, inr, quantity, when } from "@/lib/format";
import { ConfirmHandover, DriverForm } from "@/components/book/forms";
export const metadata = { title: "Drivers" };
export const dynamic = "force-dynamic";

export default async function Drivers() {
  const user = await requireUser("bookAdmin");
  const today = businessDate();
  const [drivers, pending] = await Promise.all([
    driverSummaries({ date: today }),
    listCash(user, { pendingOnly: true }),
  ]);
  const held = drivers.reduce((s, d) => s + Number(d.cashInHand), 0);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <h1>Drivers</h1>
      </header>
      <p className="bk-totals-line">
        <span>
          {count(drivers.filter((d) => d.active).length, "active driver")}
        </span>
        <span>Cash with drivers {inr(held)}</span>
      </p>
      {pending.length > 0 && (
        <section className="bk-section bk-attn" aria-labelledby="pending">
          <h2 id="pending">Cash handed to you · confirm after counting</h2>
          <ul className="bk-rows">
            {pending.map((p) => (
              <li key={p.id} className="bk-row">
                <div className="bk-row-main">
                  <strong>{p.driver}</strong>
                  <small>
                    {when(p.createdAt)}
                    {p.note && ` · ${p.note}`}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className="bk-amount">{inr(p.amount)}</span>
                  <ConfirmHandover
                    id={p.id}
                    amount={p.amount}
                    driver={p.driver}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ul className="bk-driver-cards">
        {drivers.map((d) => (
          <li key={d.id}>
            <Link
              href={`/drivers/${d.id}`}
              className={"bk-driver-card" + (d.active ? "" : " is-cancelled")}
            >
              <div className="bk-driver-top">
                <strong>
                  {d.name}
                  {!d.active &&
                    (hasLogin(d.email) ? " (login off)" : " (left)")}
                </strong>
                <ChevronRight size={16} aria-hidden="true" />
              </div>
              <dl>
                <div>
                  <dt>Today</dt>
                  <dd>
                    {count(d.receipts, "receipt")} · {quantity(d.kg)} kg
                  </dd>
                </div>
                <div>
                  <dt>Collected today</dt>
                  <dd>
                    {inr(Number(d.cashCollected) + Number(d.upiCollected))}
                  </dd>
                </div>
                <div>
                  <dt>Expenses today</dt>
                  <dd>{inr(d.expenses)}</dd>
                </div>
                <div className="accent">
                  <dt>Cash in hand</dt>
                  <dd>{inr(d.cashInHand)}</dd>
                </div>
              </dl>
            </Link>
          </li>
        ))}
      </ul>
      {user.role === "OWNER" && (
        <details className="bk-card bk-collapsible">
          <summary>
            <h2>Add a driver</h2>
          </summary>
          <DriverForm />
        </details>
      )}
    </div>
  );
}
