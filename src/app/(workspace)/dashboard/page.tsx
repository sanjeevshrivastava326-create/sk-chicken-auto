import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  ClipboardList,
  HandCoins,
  PackagePlus,
  Plus,
  Receipt,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { simpleMode } from "@/lib/mode";
import { readTrading } from "@/lib/trading/queries";
import { readReport } from "@/lib/reporting/service";
import { receivablesInsight } from "@/lib/insights";
import { shift } from "@/lib/reporting/periods";
import { inr, quantity, when } from "@/lib/format";
import {
  AgeingBars,
  Kpi,
  RefreshButton,
  TrendChart,
} from "@/components/dashboard/widgets";
export const metadata = { title: "Overview" };

type Summary = Record<string, string>;
type Report = {
  summary: Summary;
  trend: {
    date: string;
    sales: string;
    operatingProfit: string;
    grossProfit: string;
  }[];
} | null;
const n = (v: unknown) => Number(v ?? 0) || 0;
const PERIODS = { today: 1, "7d": 7, "14d": 14, "30d": 30 } as const;
type Period = keyof typeof PERIODS;
const change = (now: number, before: number) =>
  before === 0
    ? now === 0
      ? 0
      : null
    : ((now - before) / Math.abs(before)) * 100;
const nowLabel = () =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date());

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  if (simpleMode()) redirect("/today");
  const user = await requireUser();
  const admin = ["OWNER", "ACCOUNTANT"].includes(user.role);
  const requested = (await searchParams).period;
  const period: Period =
    requested && requested in PERIODS ? (requested as Period) : "14d";
  const days = PERIODS[period];
  const ops = (await readTrading(user.id, "dashboard")) as {
    legacyReviewCount?: string;
    businessDate: string;
    metrics: Record<string, string>;
  };
  const today = ops.businessDate;
  const from = shift(today, -(days - 1));
  const prevTo = shift(from, -1),
    prevFrom = shift(prevTo, -(days - 1));
  const range = (a: string, b: string) =>
    readReport(user.id, "operating-profit", {
      preset: "custom",
      from: a,
      to: b,
    }).catch(() => null) as Promise<Report>;
  const [current, previous, risk, own] = await Promise.all([
    admin ? range(from, today) : Promise.resolve(null),
    admin ? range(prevFrom, prevTo) : Promise.resolve(null),
    receivablesInsight(user.role).catch(() => null),
    !admin
      ? (readReport(user.id, "dashboard").catch(() => null) as Promise<{
          ownCash?: { cash: string };
          pendingReimbursement?: { payable: string };
        } | null>)
      : Promise.resolve(null),
  ]);
  const m = ops.metrics;
  const s = current?.summary,
    p = previous?.summary;
  const byDate = new Map((current?.trend ?? []).map((t) => [t.date, t]));
  const series = Array.from({ length: days }, (_, i) => shift(from, i)).map(
    (d) => ({
      date: d,
      sales: n(byDate.get(d)?.sales),
      profit: n(byDate.get(d)?.operatingProfit),
    }),
  );
  const periodLabel = period === "today" ? "today" : `last ${days} days`;

  return (
    <>
      <div className="dash-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">
            {when(today)} · Updated {nowLabel()} IST
          </p>
        </div>
        <div className="dash-controls">
          {admin && (
            <nav className="segmented" aria-label="Reporting period">
              {(Object.keys(PERIODS) as Period[]).map((k) => (
                <Link
                  key={k}
                  href={`/dashboard?period=${k}`}
                  aria-current={k === period ? "true" : undefined}
                  scroll={false}
                >
                  {k === "today" ? "Today" : k.toUpperCase()}
                </Link>
              ))}
            </nav>
          )}
          <RefreshButton />
        </div>
      </div>

      {admin && s && risk && (
        <>
          <section className="kpi-grid five" aria-label="Financial position">
            <Kpi
              index={0}
              label="Receivables overdue"
              value={risk.overdue}
              href="/finance/ageing"
              emphasis={risk.overdue > 0 ? "danger" : undefined}
              foot={`${inr(risk.open)} total outstanding · ${risk.open ? Math.round((risk.overdue / risk.open) * 100) : 0}% overdue`}
            />
            <Kpi
              index={1}
              label="Sales"
              value={n(s.invoicedSales)}
              href="/reports"
              delta={
                p ? change(n(s.invoicedSales), n(p.invoicedSales)) : undefined
              }
              spark={series.map((x) => x.sales)}
              foot={`Invoiced, ${periodLabel}`}
            />
            <Kpi
              index={2}
              label="Operating profit"
              tag="Provisional"
              value={n(s.operatingProfit)}
              href="/reports"
              delta={
                p
                  ? change(n(s.operatingProfit), n(p.operatingProfit))
                  : undefined
              }
              spark={series.map((x) => x.profit)}
              foot={`Gross profit ${inr(s.grossProfit)}`}
            />
            <Kpi
              index={3}
              label="Verified collections"
              value={n(s.verifiedCollections)}
              href="/payments/history"
              delta={
                p
                  ? change(n(s.verifiedCollections), n(p.verifiedCollections))
                  : undefined
              }
              foot={`${inr(s.pendingDigital)} awaiting verification`}
            />
            <Kpi
              index={4}
              label="Cash and bank"
              value={n(s.cash) + n(s.bank)}
              href="/payments/custody"
              foot={`Cash ${inr(s.cash)} · Bank ${inr(s.bank)}`}
            />
          </section>

          <div className="dash-grid">
            <section className="card" aria-labelledby="queue-title">
              <div className="card-head">
                <h2 id="queue-title">Action queue</h2>
                <small>Sorted by money at risk</small>
              </div>
              {risk.queue.length ? (
                <ol className="queue">
                  {risk.queue.map((q) => (
                    <li key={q.key}>
                      <span className={"queue-amount " + q.tone}>
                        {q.amount !== null ? inr(q.amount) : q.count}
                      </span>
                      <span className="queue-text">
                        <strong>{q.label}</strong>
                        <small>
                          {q.count} item{q.count === 1 ? "" : "s"} · {q.owner}
                          {q.oldest ? " · oldest " + when(q.oldest) : ""}
                        </small>
                      </span>
                      <Link className="button" href={q.href}>
                        {q.action}
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="muted">Nothing is waiting for action.</p>
              )}
            </section>
            <section className="card" aria-labelledby="trend-title">
              <div className="card-head">
                <h2 id="trend-title">Sales and operating profit</h2>
                <div className="legend">
                  <span>
                    <i style={{ background: "var(--chart-1)" }} />
                    Sales
                  </span>
                  <span>
                    <i
                      style={{
                        background: "var(--text)",
                        height: 2,
                        verticalAlign: 3,
                      }}
                    />
                    Operating profit{" "}
                    <span className="kpi-tag">Provisional</span>
                  </span>
                </div>
              </div>
              <TrendChart points={series} />
            </section>
          </div>

          <div className="dash-grid even">
            <section className="card" aria-labelledby="ageing-title">
              <div className="card-head">
                <h2 id="ageing-title">Receivables ageing</h2>
                <Link href="/finance/ageing" className="text-link">
                  Open ageing <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
              <AgeingBars buckets={risk.buckets} />
            </section>
            <section className="card" aria-labelledby="top-title">
              <div className="card-head">
                <h2 id="top-title">Top overdue customers</h2>
                <Link href="/finance/customer-ledger" className="text-link">
                  Customer ledger <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
              {risk.top.length ? (
                <ul className="ranked">
                  {risk.top.map((c) => (
                    <li key={c.id}>
                      <Link href={"/finance/customer-ledger?id=" + c.id}>
                        <span>
                          <strong>{c.name}</strong>
                          <small>
                            {c.invoices} invoice{c.invoices === 1 ? "" : "s"} ·
                            due since {when(c.oldestDue)}
                          </small>
                        </span>
                        <span className="num danger-text">
                          {inr(c.overdue)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No overdue customers.</p>
              )}
            </section>
          </div>
        </>
      )}

      {!admin && (
        <section className="kpi-grid" aria-label="Your day">
          {user.role === "DRIVER" ? (
            <>
              <Kpi
                index={0}
                label="Cash in hand"
                value={n(own?.ownCash?.cash)}
                href="/payments/custody"
                emphasis="accent"
                foot="Hand over at the end of the day"
              />
              <Kpi
                index={1}
                label="Reimbursement due"
                value={n(own?.pendingReimbursement?.payable)}
                href="/expenses/reimbursements"
                foot="Approved personal expenses"
              />
              <CountTile
                icon={<Truck size={15} />}
                label="Assigned trips today"
                value={m.assignedTrips}
                href="/deliveries"
                foot={`${m.completedDeliveries ?? "0"} delivery lines completed`}
              />
              <CountTile
                icon={<AlertTriangle size={15} />}
                label="Delivery exceptions"
                value={m.deliveryExceptions}
                href="/delivery-history"
                foot="Shortages or returns to resolve"
                alert={n(m.deliveryExceptions) > 0}
              />
            </>
          ) : (
            <>
              <CountTile
                icon={<ShoppingCart size={15} />}
                label="Orders booked today"
                value={m.ordersBookedToday}
                href="/orders"
                foot={`${m.pendingConfirmations ?? "0"} awaiting confirmation`}
              />
              <CountTile
                icon={<ClipboardList size={15} />}
                label="Active confirmed orders"
                value={m.confirmedOrders}
                href="/orders"
                foot={`${m.pendingDispatches ?? "0"} awaiting dispatch`}
              />
              <CountTile
                icon={<PackagePlus size={15} />}
                label="Available stock"
                value={quantity(m.availablePieces ?? 0) + " pcs"}
                href="/stock"
                foot={quantity(m.availableKg ?? 0) + " kg"}
              />
              <Kpi
                index={3}
                label="Your cash in hand"
                value={n(own?.ownCash?.cash)}
                href="/payments/collect"
                foot="Collections you hold"
              />
            </>
          )}
        </section>
      )}

      {user.role !== "DRIVER" && (
        <section className="card ops" aria-labelledby="ops-title">
          <div className="card-head">
            <h2 id="ops-title">Operations today</h2>
          </div>
          <dl className="ops-strip">
            {[
              ["Booked today", m.ordersBookedToday, "/orders"],
              ["Pending confirmation", m.pendingConfirmations, "/orders"],
              ["Awaiting dispatch", m.pendingDispatches, "/deliveries"],
              ["Awaiting delivery", m.pendingDeliveries, "/deliveries"],
              [
                "Delivered today",
                quantity(m.deliveredPiecesToday ?? 0) + " pcs",
                "/delivery-history",
              ],
              ["Stock discrepancies", m.stockDiscrepancies, "/stock"],
            ].map(([label, value, href]) => (
              <div key={label}>
                <Link href={href ?? "/dashboard"}>
                  <dt>{label}</dt>
                  <dd>{value ?? "0"}</dd>
                </Link>
              </div>
            ))}
          </dl>
        </section>
      )}

      {!admin && (
        <section className="card" aria-labelledby="actions-title">
          <div className="card-head">
            <h2 id="actions-title">Quick actions</h2>
          </div>
          <div className="quick-actions">
            {(user.role === "DRIVER"
              ? [
                  {
                    href: "/deliveries",
                    label: "Record a delivery",
                    icon: Truck,
                  },
                  {
                    href: "/payments/collect",
                    label: "Collect payment",
                    icon: HandCoins,
                  },
                  {
                    href: "/payments/handover",
                    label: "Hand over cash",
                    icon: Wallet,
                  },
                  {
                    href: "/expenses/create",
                    label: "Add an expense",
                    icon: Banknote,
                  },
                ]
              : [
                  { href: "/orders?new=1", label: "New order", icon: Plus },
                  { href: "/customers", label: "Customers", icon: Users },
                  { href: "/rates", label: "Customer rates", icon: Receipt },
                  {
                    href: "/payments/collect",
                    label: "Collect payment",
                    icon: HandCoins,
                  },
                ]
            ).map((a) => (
              <Link key={a.label} href={a.href}>
                <a.icon size={17} aria-hidden="true" />
                {a.label}
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function CountTile({
  icon,
  label,
  value,
  href,
  foot,
  alert,
}: {
  icon: React.ReactNode;
  label: string;
  value?: string;
  href: string;
  foot: string;
  alert?: boolean;
}) {
  return (
    <Link href={href} className={"kpi " + (alert ? "danger" : "")}>
      <span className="kpi-label">
        {icon} {label}
      </span>
      <span className="kpi-value">{value ?? "0"}</span>
      <span className="kpi-foot">{foot}</span>
    </Link>
  );
}
