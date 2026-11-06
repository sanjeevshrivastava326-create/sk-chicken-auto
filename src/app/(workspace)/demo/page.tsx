import {
  ArrowUpRight,
  IndianRupee,
  ShoppingBasket,
  Wallet,
  Truck,
  Package,
  ClipboardList,
  CircleHelp,
} from "lucide-react";
import { requireUser } from "@/lib/session";
import { getDashboard } from "@/lib/dashboard";
export const metadata = { title: "Demo snapshot" };
const labels: Record<
  string,
  { label: string; detail: string; money?: boolean }
> = {
  sales: {
    label: "Today's sales",
    detail: "Value of sales · not collections",
    money: true,
  },
  purchases: {
    label: "Purchases",
    detail: "Purchase value · not cash paid",
    money: true,
  },
  cashCollections: {
    label: "Cash collections",
    detail: "Cash received from customers",
    money: true,
  },
  digitalCollections: {
    label: "Digital collections",
    detail: "Verified receipts · sample only",
    money: true,
  },
  outstanding: {
    label: "Customer dues",
    detail: "Closing receivables · sample only",
    money: true,
  },
  driverCash: {
    label: "Cash held by drivers",
    detail: "Custody balance · not income",
    money: true,
  },
  expenses: {
    label: "Expenses",
    detail: "Recorded expense value",
    money: true,
  },
  pendingOrders: { label: "Pending orders", detail: "Awaiting fulfilment" },
  pendingDeliveries: {
    label: "Pending deliveries",
    detail: "Awaiting delivery confirmation",
  },
  stockKg: { label: "Stock by weight", detail: "Kilograms · sample only" },
  stockPieces: { label: "Stock by quantity", detail: "Pieces · separate unit" },
  unreconciled: {
    label: "Needs reconciliation",
    detail: "Digital transactions to review",
  },
};
const currency = (value: string) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(Number(value));
export default async function Dashboard() {
  const user = await requireUser("audit");
  const data = await getDashboard(user.role);
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">THE DAILY PICTURE</p>
          <h1>
            Business overview<span className="heading-dot">.</span>
          </h1>
          <p className="muted">
            Welcome, {user.name}. Here’s your workspace at a glance.
          </p>
        </div>
        <div className="date-chip">
          SAMPLE BUSINESS DATE
          <strong>{data.businessDate ?? "No sample loaded"}</strong>
          <span>Asia/Kolkata · INR</span>
        </div>
      </div>
      <div className="demo-banner">
        <span className="demo-tag">DEMO DATA</span>
        <p>
          Illustrative figures from a seeded snapshot. These are not live sales,
          accounting records or today’s actual results.
        </p>
      </div>
      <div className="section-title">
        <h2>Your daily snapshot</h2>
        <span>Role: {user.role.toLowerCase()}</span>
      </div>
      {Object.keys(data.metrics).length ? (
        <section className="metric-grid" aria-label="Demo business metrics">
          {Object.entries(data.metrics).map(([key, value], index) => {
            const item = labels[key];
            const Icon = [
              IndianRupee,
              ShoppingBasket,
              Wallet,
              Truck,
              Package,
              ClipboardList,
            ][index % 6];
            return (
              <article
                className={`metric-card ${index === 0 ? "featured" : ""}`}
                key={key}
              >
                <div className="metric-label">
                  {item.label}
                  <Icon size={18} />
                </div>
                <div className="metric-value">
                  {item.money
                    ? currency(value)
                    : key === "stockKg"
                      ? `${value} kg`
                      : value}
                </div>
                <p>{item.detail}</p>
                <span className="sample-marker">
                  Sample <ArrowUpRight size={13} />
                </span>
              </article>
            );
          })}
        </section>
      ) : (
        <section className="panel empty">
          <Truck size={32} />
          <h2>
            {user.role === "DRIVER"
              ? "Your delivery day starts here"
              : "No sample snapshot loaded"}
          </h2>
          <p>
            {user.role === "DRIVER"
              ? "Assigned deliveries and your own cash custody will appear after the delivery and accounting phases. No delivery records are available yet."
              : "Ask the administrator to run the optional development seed."}
          </p>
        </section>
      )}
      <div className="bottom-grid">
        <section className="panel">
          <div className="section-title">
            <h2>Keep the numbers clear</h2>
            <CircleHelp size={19} />
          </div>
          <div className="explain-row">
            <span className="explain-icon">
              <ShoppingBasket size={20} />
            </span>
            <div>
              <strong>Sales ≠ collections</strong>
              <p>
                A credit sale creates a due. A receipt changes cash or bank
                balances.
              </p>
            </div>
          </div>
          <div className="explain-row">
            <span className="explain-icon">
              <Wallet size={20} />
            </span>
            <div>
              <strong>Profit needs cost data</strong>
              <p>
                Gross margin and net profit are unavailable until verified
                costs, stock movements and expenses are recorded.
              </p>
            </div>
          </div>
        </section>
        <section className="panel next-panel">
          <p className="eyebrow">WHAT’S NEXT</p>
          <h2>
            A foundation for your
            <br />
            whole working day.
          </h2>
          <p>
            Customer and supplier records, products, orders, purchases and
            delivery workflows are available from the operational navigation.
          </p>
          <span className="status-pill">Trading operations · Planned</span>
        </section>
      </div>
      {user.role === "OWNER" && (
        <section className="ai-bar">
          <div>
            <strong>Ask AI</strong>
            <p>Read-only business answers are planned for Phase 5.</p>
          </div>
          <button disabled aria-label="Ask AI available in Phase 5">
            Available in Phase 5
          </button>
        </section>
      )}
    </>
  );
}
