import Link from "next/link";
import { notFound } from "next/navigation";
import { CirclePlus, HandCoins, ReceiptIndianRupee } from "lucide-react";
import { requireUser } from "@/lib/session";
import { hasLogin } from "@/lib/book/labels";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";
import {
  driverSummaries,
  listCash,
  listExpenses,
  listReceipts,
} from "@/lib/book/queries";
import { count, inr, quantity } from "@/lib/format";
import { CashList, ExpenseList, ReceiptList } from "@/components/book/lists";
import {
  CancelControl,
  CashForm,
  ConfirmHandover,
  DriverActive,
} from "@/components/book/forms";
import { EditLink, EditingNote } from "@/components/book/edit-link";
export const metadata = { title: "Driver" };
export const dynamic = "force-dynamic";

export default async function DriverPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const editId = (await searchParams).edit;
  const user = await requireUser("bookAdmin");
  const { id } = await params;
  const today = businessDate();
  const [[d], [all], receipts, expenses, cash] = await Promise.all([
    driverSummaries({ driverId: id, date: today }),
    driverSummaries({ driverId: id }),
    listReceipts(user, {
      driverId: id,
      from: shift(today, -6),
      to: today,
      limit: 100,
    }),
    listExpenses(user, {
      driverId: id,
      from: shift(today, -29),
      to: today,
      limit: 100,
    }),
    listCash(user, { driverId: id, limit: 100 }),
  ]);
  if (!d) notFound();
  // Owner editing an advance or a handover.
  const editing = cash.find((x) => x.id === editId && !x.cancelledAt);
  const editOf = (kind: "ADVANCE" | "HANDOVER") =>
    editing?.kind === kind
      ? { id: editing.id, amount: editing.amount, note: editing.note, date: editing.date }
      : undefined;
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>{d.name}</h1>
          <p className="muted">
            {hasLogin(d.email)
              ? d.email + (d.active ? "" : " · login off")
              : "No login · you enter his records" +
                (d.active ? "" : " · left")}
          </p>
        </div>
        {user.role === "OWNER" && d.role === "DRIVER" && (
          <DriverActive
            id={d.id}
            active={d.active}
            name={d.name}
            hasLogin={hasLogin(d.email)}
          />
        )}
      </header>
      <section className="bk-stats" aria-label="Driver summary">
        <div className="bk-stat accent">
          <span className="bk-stat-label">Cash in hand</span>
          <span className="bk-stat-value">{inr(d.cashInHand)}</span>
          {Number(d.pendingHandover) > 0 && (
            <span className="bk-stat-foot">
              {inr(d.pendingHandover)} handed over, waiting for you
            </span>
          )}
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Today</span>
          <span className="bk-stat-value">{quantity(d.kg)} kg</span>
          <span className="bk-stat-foot">
            {count(d.receipts, "receipt")} · {inr(d.sales)}
          </span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Collected today</span>
          <span className="bk-stat-value">{inr(d.cashCollected)}</span>
          <span className="bk-stat-foot">cash · UPI {inr(d.upiCollected)}</span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">All-time</span>
          <span className="bk-stat-value small">
            Advances {inr(all?.advances ?? 0)}
          </span>
          <span className="bk-stat-foot">
            Expenses {inr(all?.expenses ?? 0)} · Handed{" "}
            {inr(all?.handedOver ?? 0)}
          </span>
        </div>
      </section>
      <p className="muted bk-hint">
        Cash in hand = advances + cash collected − expenses − cash handed to
        you.
      </p>

      <nav className="bk-actions three" aria-label={`Enter for ${d.name}`}>
        <Link
          href={`/receipts/new?driver=${d.id}`}
          className="bk-action primary-action"
        >
          <CirclePlus aria-hidden="true" />
          <span>Receipt for {d.name}</span>
        </Link>
        <Link
          href={`/trip-expenses?new=1&driver=${d.id}`}
          className="bk-action"
        >
          <ReceiptIndianRupee aria-hidden="true" />
          <span>Expense for {d.name}</span>
        </Link>
        <Link href="/collect" className="bk-action">
          <HandCoins aria-hidden="true" />
          <span>Due collected</span>
        </Link>
      </nav>

      <div className="bk-two-col">
        <section className="bk-card" aria-labelledby="adv">
          <h2 id="adv">{editOf("ADVANCE") ? "Edit advance" : "Give advance"}</h2>
          {editOf("ADVANCE") && <EditingNote what="advance" back={`/drivers/${d.id}`} />}
          <CashForm
            key={editOf("ADVANCE")?.id ?? "adv"}
            edit={editOf("ADVANCE")}
            kind="giveAdvance"
            driverId={d.id}
            label="Advance amount (₹)"
            withDate
          />
        </section>
        <section className="bk-card" aria-labelledby="recv">
          <h2 id="recv">
            {editOf("HANDOVER") ? "Edit cash received" : "Record cash received"}
          </h2>
          {editOf("HANDOVER") && <EditingNote what="entry" back={`/drivers/${d.id}`} />}
          <CashForm
            key={editOf("HANDOVER")?.id ?? "recv"}
            edit={editOf("HANDOVER")}
            kind="handover"
            driverId={d.id}
            max={Number(d.cashInHand) + Number(editOf("HANDOVER")?.amount ?? 0)}
            label="Cash received (₹)"
            withDate
          />
        </section>
      </div>

      <section className="bk-section">
        <h2>Advances and handovers</h2>
        <CashList
          entries={cash}
          showDriver={false}
          actions={(x) => (
            <>
              {x.kind === "HANDOVER" && !x.confirmedAt && (
                <ConfirmHandover id={x.id} amount={x.amount} driver={d.name} />
              )}
              {!x.cancelledAt && <EditLink href={`/drivers/${d.id}?edit=${x.id}#adv`} />}
              <CancelControl type="cancelCash" id={x.id} what="entry" />
            </>
          )}
        />
      </section>
      <section className="bk-section">
        <h2>Expenses · last 30 days</h2>
        <ExpenseList
          expenses={expenses}
          showDriver={false}
          actions={(e) => (
            <>
              {!e.cancelledAt && <EditLink href={`/trip-expenses?edit=${e.id}`} />}
              <CancelControl type="cancelExpense" id={e.id} what="expense" />
            </>
          )}
        />
      </section>
      <section className="bk-section">
        <h2>Receipts · last 7 days</h2>
        <ReceiptList
          receipts={receipts}
          showDriver={false}
          showDate
          empty="No receipts in the last 7 days."
        />
      </section>
    </div>
  );
}
