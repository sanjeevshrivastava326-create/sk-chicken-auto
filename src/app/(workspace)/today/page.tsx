import Link from "next/link";
import {
  CirclePlus,
  HandCoins,
  ReceiptIndianRupee,
  Wallet,
  ChevronRight,
} from "lucide-react";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import {
  dayTotals,
  driverSummaries,
  isAdmin,
  listCash,
  listReceipts,
} from "@/lib/book/queries";
import { inr, quantity, greeting, when, count } from "@/lib/format";
import { ReceiptList } from "@/components/book/lists";
import { ConfirmHandover } from "@/components/book/forms";
import { InstallApp } from "@/components/shell/install-app";
import { Odometer } from "@/ui/odometer";
import { Tilt } from "@/ui/tilt";
import { PullRefresh } from "@/ui/pull-refresh";
export const metadata = { title: "Today" };
export const dynamic = "force-dynamic";

export default async function Today() {
  const user = await requireUser("book");
  const today = businessDate();
  const admin = isAdmin(user.role);
  const first = user.name.split(" ")[0];

  if (!admin) {
    const [t, [me], receipts] = await Promise.all([
      dayTotals(today, user.id),
      driverSummaries({ driverId: user.id, date: today }),
      listReceipts(user, { from: today, to: today, limit: 50 }),
    ]);
    return (
      <div className="bk-page">
        <header className="bk-hello">
          <p className="muted">{when(today)}</p>
          <h1>
            {greeting()}, {first}
          </h1>
        </header>
        <section className="bk-stats" aria-label="My day">
          <Stat label="Deliveries" value={String(t.receipts)} />
          <Stat label="Kg delivered" value={quantity(t.kg)} />
          <Stat label="Sales" value={inr(t.sales)} />
          <Stat
            label="Cash in hand"
            value={inr(me?.cashInHand ?? 0)}
            tone="accent"
            href="/cash"
          />
        </section>
        <nav className="bk-actions" aria-label="Quick actions">
          <Link href="/receipts/new" className="bk-action primary-action">
            <CirclePlus aria-hidden="true" />
            <span>New receipt</span>
          </Link>
          <Link href="/collect" className="bk-action">
            <HandCoins aria-hidden="true" />
            <span>Collect due</span>
          </Link>
          <Link href="/trip-expenses?new=1" className="bk-action">
            <ReceiptIndianRupee aria-hidden="true" />
            <span>Add expense</span>
          </Link>
          <Link href="/cash" className="bk-action">
            <Wallet aria-hidden="true" />
            <span>Hand over cash</span>
          </Link>
        </nav>
        <section className="bk-section">
          <div className="bk-section-head">
            <h2>Today&apos;s receipts</h2>
            <Link href="/receipts">All</Link>
          </div>
          <ReceiptList
            receipts={receipts}
            showDriver={false}
            empty="No deliveries yet today. Tap New receipt at a shop."
          />
        </section>
        <section className="bk-section">
          <h2>Money today</h2>
          <dl className="bk-sum wide">
            <div>
              <dt>Cash collected</dt>
              <dd>{inr(t.cash)}</dd>
            </div>
            <div>
              <dt>UPI collected</dt>
              <dd>{inr(t.upi)}</dd>
            </div>
            <div className={Number(t.newDue) > 0 ? "warn" : ""}>
              <dt>Given on credit</dt>
              <dd>{inr(t.newDue)}</dd>
            </div>
            <div>
              <dt>My expenses</dt>
              <dd>{inr(t.expenses)}</dd>
            </div>
          </dl>
        </section>
      </div>
    );
  }

  const [t, drivers, receipts, pending] = await Promise.all([
    dayTotals(today, null),
    driverSummaries({ date: today }),
    listReceipts(user, { from: today, to: today, limit: 8 }),
    listCash(user, { pendingOnly: true }),
  ]);
  return (
    <div className="bk-page skc-enter">
      <PullRefresh />
      <Tilt className="skc-hero-tilt">
      <section className="skc-hero" aria-label="Today">
        <div className="skc-hero-top">
          <p className="skc-hero-hello">
            {greeting()}, {first}
            <span>{when(today)}</span>
          </p>
          <span className="skc-hero-badge">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/sk-chicken-logo.jpg" alt="" width={512} height={382} />
          </span>
        </div>
        <h1 className="sr-only">Today</h1>
        <p className="skc-hero-label">Sales today</p>
        <Odometer className="skc-hero-value" value={inr(t.sales)} />
        <div className="skc-hero-meta">
          <span>
            <strong>{quantity(t.kg)} kg</strong> delivered
          </span>
          <span>
            <strong>{t.receipts}</strong> {t.receipts === 1 ? "receipt" : "receipts"}
          </span>
          <span>
            <strong>{inr(t.cash)}</strong> cash
          </span>
        </div>
      </section>
      </Tilt>
      <InstallApp />
      <section className="bk-stats" aria-label="Today in figures">
        <Stat
          label="Chicken delivered"
          value={`${quantity(t.kg)} kg`}
          foot={
            Number(t.boughtKg) > 0
              ? `Bought ${quantity(t.boughtKg)} kg · shrinkage ${Number(t.shrinkage) > 0 ? "+" : ""}${t.shrinkage}%`
              : count(t.receipts, "receipt")
          }
          href={Number(t.boughtKg) > 0 ? "/profit" : "/receipts"}
        />
        <Stat
          label="Cash received"
          value={inr(t.cash)}
          foot={`UPI ${inr(t.upi)}`}
        />
        <Stat
          label="New credit today"
          value={inr(t.newDue)}
          foot={`Dues paid ${inr(t.duesCollected)}`}
          tone={Number(t.newDue) > 0 ? "warn" : undefined}
        />
        <Stat
          label="All parties owe"
          value={inr(t.totalDue)}
          href="/shops?sort=due"
          tone="accent"
        />
      </section>

      <nav className="bk-actions" aria-label="Enter for a driver">
        <Link href="/receipts/new" className="bk-action primary-action">
          <CirclePlus aria-hidden="true" />
          <span>New receipt</span>
        </Link>
        <Link href="/collect" className="bk-action">
          <HandCoins aria-hidden="true" />
          <span>Collect due</span>
        </Link>
        <Link href="/costs" className="bk-action">
          <ReceiptIndianRupee aria-hidden="true" />
          <span>Add expense</span>
        </Link>
        <Link href="/drivers" className="bk-action">
          <Wallet aria-hidden="true" />
          <span>Advance / cash</span>
        </Link>
      </nav>

      {pending.length > 0 && (
        <section className="bk-section bk-attn" aria-labelledby="handovers">
          <h2 id="handovers">Cash handed to you · confirm after counting</h2>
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

      <section className="bk-section" aria-labelledby="drivers-today">
        <div className="bk-section-head">
          <h2 id="drivers-today">Drivers today</h2>
          <Link href="/drivers">Manage</Link>
        </div>
        {drivers.length ? (
          <ul className="bk-driver-cards">
            {drivers.map((d) => (
              <li key={d.id}>
                <Link href={`/drivers/${d.id}`} className="bk-driver-card">
                  <div className="bk-driver-top">
                    <strong>{d.name}</strong>
                    <ChevronRight size={16} aria-hidden="true" />
                  </div>
                  <dl>
                    <div>
                      <dt>Deliveries</dt>
                      <dd>
                        {count(d.receipts, "receipt")} · {quantity(d.kg)} kg
                      </dd>
                    </div>
                    <div>
                      <dt>Sales</dt>
                      <dd>{inr(d.sales)}</dd>
                    </div>
                    <div>
                      <dt>Expenses</dt>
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
        ) : (
          <p className="muted">
            No drivers yet. <Link href="/drivers">Add a driver</Link>.
          </p>
        )}
      </section>

      <section className="bk-section">
        <div className="bk-section-head">
          <h2>Latest receipts</h2>
          <Link href="/receipts">All receipts</Link>
        </div>
        <ReceiptList
          receipts={receipts}
          showDriver
          empty="No deliveries yet today."
        />
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  foot,
  href,
  tone,
}: {
  label: string;
  value: string;
  foot?: string;
  href?: string;
  tone?: "accent" | "warn";
}) {
  const body = (
    <>
      <span className="bk-stat-label">{label}</span>
      <span className="bk-stat-value">{value}</span>
      {foot && <span className="bk-stat-foot">{foot}</span>}
    </>
  );
  return href ? (
    <Link href={href} className={"bk-stat " + (tone ?? "")}>
      {body}
    </Link>
  ) : (
    <div className={"bk-stat " + (tone ?? "")}>{body}</div>
  );
}
