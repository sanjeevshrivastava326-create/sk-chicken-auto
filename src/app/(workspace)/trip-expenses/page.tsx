import Link from "next/link";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";
import {
  driverSummaries,
  entryPeople,
  isAdmin,
  listExpenses,
} from "@/lib/book/queries";
import { ExpenseList } from "@/components/book/lists";
import { CancelControl, ExpenseForm } from "@/components/book/forms";
import { count, inr } from "@/lib/format";
import { EditLink, EditingNote } from "@/components/book/edit-link";
import { db } from "@/lib/db";
export const metadata = { title: "Expenses" };
export const dynamic = "force-dynamic";

export default async function TripExpenses({
  searchParams,
}: {
  searchParams: Promise<{ driver?: string; range?: string; new?: string; edit?: string }>;
}) {
  const user = await requireUser("book");
  const admin = isAdmin(user.role);
  const sp = await searchParams;
  const today = businessDate();
  const days = sp.range === "30d" ? 29 : sp.range === "today" ? 0 : 6;
  const [expenses, drivers, people] = await Promise.all([
    listExpenses(user, {
      driverId: sp.driver || undefined,
      from: shift(today, -days),
      to: today,
      limit: 500,
    }),
    admin ? driverSummaries() : Promise.resolve([]),
    admin ? entryPeople(user) : Promise.resolve(undefined),
  ]);
  // The driver picked in the filter is the default for a new expense.
  const forForm = people && [
    ...people.filter((p) => p.id === sp.driver),
    ...people.filter((p) => p.id !== sp.driver),
  ];
  const total = expenses
    .filter((e) => !e.cancelledAt)
    .reduce((s, e) => s + Number(e.amount), 0);
  const range = sp.range ?? "7d";
  const old =
    admin && sp.edit
      ? await db.driverExpense.findUnique({ where: { id: sp.edit }, omit: { photo: true } })
      : null;
  const editing = old && !old.cancelledAt ? old : null;
  const href = (p: Record<string, string | undefined>) =>
    "/trip-expenses?" +
    new URLSearchParams(
      Object.entries({ range, driver: sp.driver, ...p }).filter(
        (e): e is [string, string] => !!e[1],
      ),
    ).toString();
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <h1>{admin ? "Driver expenses" : "My expenses"}</h1>
      </header>
      {
        <details
          className="bk-card bk-collapsible"
          open={!admin || !!sp.new || !!editing}
        >
          <summary>
            <h2>{editing ? "Edit expense" : "Add expense"}</h2>
          </summary>
          {editing && <EditingNote what="expense" back="/trip-expenses" />}
          <ExpenseForm
            key={editing?.id ?? sp.driver ?? ""}
            drivers={forForm}
            edit={
              editing
                ? {
                    id: editing.id,
                    driverId: editing.driverId,
                    date: editing.date,
                    category: editing.category,
                    amount: String(editing.amount),
                    note: editing.note,
                  }
                : undefined
            }
          />
        </details>
      }
      <div className="bk-filters">
        <nav className="segmented" aria-label="Period">
          {[
            ["today", "Today"],
            ["7d", "7 days"],
            ["30d", "30 days"],
          ].map(([k, l]) => (
            <Link
              key={k}
              href={href({ range: k })}
              aria-current={range === k ? "true" : undefined}
            >
              {l}
            </Link>
          ))}
        </nav>
        {admin && drivers.length > 0 && (
          <nav className="bk-chips" aria-label="Driver">
            <Link
              href={href({ driver: undefined })}
              aria-current={!sp.driver ? "true" : undefined}
            >
              All drivers
            </Link>
            {drivers.map((d) => (
              <Link
                key={d.id}
                href={href({ driver: d.id })}
                aria-current={sp.driver === d.id ? "true" : undefined}
              >
                {d.name}
              </Link>
            ))}
          </nav>
        )}
      </div>
      <p className="bk-totals-line">
        <span>
          {count(expenses.filter((e) => !e.cancelledAt).length, "expense")}
        </span>
        <span>Total {inr(total)}</span>
      </p>
      <ExpenseList
        expenses={expenses}
        showDriver={admin}
        actions={
          admin
            ? (e) => (
                <>
                  <EditLink href={`/trip-expenses?edit=${e.id}`} />
                  <CancelControl type="cancelExpense" id={e.id} what="expense" />
                </>
              )
            : undefined
        }
      />
    </div>
  );
}
