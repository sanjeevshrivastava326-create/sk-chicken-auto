import Link from "next/link";
import { Paperclip, Truck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import {
  listBusinessExpenses,
  usedExpenseCategories,
} from "@/lib/book/queries";
import { BUSINESS_EXPENSE_SUGGESTIONS } from "@/lib/book/validation";
import { inr, when } from "@/lib/format";
import { CancelControl } from "@/components/book/forms";
import { ShopExpenseForm } from "@/components/book/shop-expense-form";
import { EditLink, EditingNote } from "@/components/book/edit-link";
export const metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(m + "-01T00:00:00Z"),
  );
const VIA: Record<string, string> = { CASH: "Cash", UPI: "UPI", BANK: "Bank" };

export default async function Costs({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireUser("bookAdmin");
  const editId = (await searchParams).edit;
  const today = businessDate();
  const month = today.slice(0, 7);
  const [rows, used] = await Promise.all([
    listBusinessExpenses({ from: month + "-01", to: today }),
    usedExpenseCategories(),
  ]);
  // Most-used first, then the common list.
  const categories = [...new Set([...used, ...BUSINESS_EXPENSE_SUGGESTIONS])];
  const live = rows.filter((r) => !r.cancelledAt);
  const editing = live.find((r) => r.id === editId);
  const total = live.reduce((t, r) => t + Number(r.amount), 0);
  const byCat = [
    ...live
      .reduce(
        (m, r) =>
          m.set(r.category, (m.get(r.category) ?? 0) + Number(r.amount)),
        new Map<string, number>(),
      )
      .entries(),
  ].sort((a, b) => b[1] - a[1]);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Expenses</h1>
        <Link href="/trip-expenses?new=1" className="button">
          <Truck size={16} aria-hidden="true" /> Driver trip expense
        </Link>
      </header>
      <p className="muted">
        Shop and other costs: rent, electricity, ice, bags, vehicle, licence,
        miscellaneous. All of them count in Profit.
      </p>
      <section className="bk-section" aria-labelledby="add">
        <h2 id="add">{editing ? "Edit expense" : "Add an expense"}</h2>
        {editing && <EditingNote what="expense" back="/costs" />}
        <ShopExpenseForm
          key={editing?.id ?? "new"}
          categories={categories}
          edit={editing}
        />
      </section>
      <section className="bk-section" aria-labelledby="month">
        <div className="bk-section-head">
          <h2 id="month">
            {monthName(month)} · {inr(total)}
          </h2>
          <Link href="/export">Download</Link>
        </div>
        {byCat.length > 0 && (
          <ul className="bk-cat-totals" aria-label="By category">
            {byCat.map(([c, v]) => (
              <li key={c}>
                <span>{c}</span>
                <strong>{inr(v)}</strong>
              </li>
            ))}
          </ul>
        )}
        {rows.length ? (
          <ul className="bk-rows">
            {rows.map((e) => (
              <li
                key={e.id}
                className={"bk-row" + (e.cancelledAt ? " is-cancelled" : "")}
              >
                <div className="bk-row-main">
                  <strong>{e.category}</strong>
                  <small>
                    {when(e.date)} · {VIA[e.paidVia] ?? e.paidVia}
                    {e.vehicle && ` · ${e.vehicle}`}
                    {e.note && ` · ${e.note}`}
                  </small>
                  {e.cancelledAt && (
                    <small className="danger-text">
                      Cancelled: {e.cancelReason}
                    </small>
                  )}
                </div>
                <div className="bk-row-side">
                  <span className="bk-amount">{inr(e.amount)}</span>
                  {e.hasPhoto && (
                    <a
                      href={`/api/book/image?kind=shop-expense&id=${e.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="bk-badge"
                    >
                      <Paperclip size={13} aria-hidden="true" /> Bill
                    </a>
                  )}
                  {!e.cancelledAt && <EditLink href={`/costs?edit=${e.id}`} />}
                  {!e.cancelledAt && (
                    <CancelControl
                      type="cancelBusinessExpense"
                      id={e.id}
                      what="expense"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No expenses this month yet.</p>
        )}
      </section>
    </div>
  );
}
