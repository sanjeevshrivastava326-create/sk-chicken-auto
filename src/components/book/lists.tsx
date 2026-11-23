import Link from "next/link";
import { CircleCheck, Clock, Ban, Paperclip } from "lucide-react";
import { inr, quantity, when } from "@/lib/format";
import { PAYMENT_LABEL, paymentMode } from "@/lib/book/math";
import type {
  CashEntry,
  DuePaymentRow,
  Expense,
  Receipt,
} from "@/lib/book/queries";

const time = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));

// The business day the owner chose, with the time only when it was entered
// on that same day (records copied from paper later show just the day).
const isoDay = (iso: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(iso),
  );
const dayAndTime = (day: string, createdAt: string) =>
  isoDay(createdAt) === day ? when(createdAt) : when(day);

export function ReceiptStatus({ r }: { r: Receipt }) {
  if (r.cancelledAt)
    return (
      <span className="bk-badge cancelled">
        <Ban size={13} aria-hidden="true" /> Cancelled
      </span>
    );
  if (r.confirmedAt)
    return (
      <span className="bk-badge ok">
        <CircleCheck size={13} aria-hidden="true" /> Shop confirmed
      </span>
    );
  return (
    <span className="bk-badge wait">
      <Clock size={13} aria-hidden="true" /> Waiting for shop
    </span>
  );
}

export function ReceiptList({
  receipts,
  showDriver,
  empty,
  showDate,
}: {
  receipts: Receipt[];
  showDriver: boolean;
  empty: string;
  showDate?: boolean;
}) {
  if (!receipts.length) return <p className="bk-empty-box">{empty}</p>;
  return (
    <ul className="bk-rows">
      {receipts.map((r) => {
        const mode = paymentMode(r.amount, r.cash, r.upi);
        return (
          <li key={r.id}>
            <Link
              href={`/receipts/${r.id}`}
              className={"bk-row link" + (r.cancelledAt ? " is-cancelled" : "")}
            >
              <div className="bk-row-main">
                <strong>{r.shop}</strong>
                <small>
                  {r.number} · {showDate ? when(r.date) + " " : ""}
                  {time(r.createdAt)}
                  {showDriver && ` · ${r.driver}`}
                </small>
                <small>
                  {quantity(r.kg)} kg × ₹{r.rate}
                  {r.shopRate && Number(r.shopRate) !== Number(r.rate) && (
                    <em className="bk-flag"> rate changed</em>
                  )}
                </small>
              </div>
              <div className="bk-row-side">
                <span className="bk-amount">{inr(r.amount)}</span>
                <span className={"bk-pay " + mode.toLowerCase()}>
                  {PAYMENT_LABEL[mode]}
                  {Number(r.due) > 0 &&
                    !r.cancelledAt &&
                    ` · due ${inr(r.due)}`}
                </span>
                <ReceiptStatus r={r} />
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const CATEGORY: Record<string, string> = {
  PETROL: "Petrol / diesel",
  FOOD: "Food",
  TOLL: "Toll / parking",
  REPAIR: "Repair",
  OTHER: "Other",
};
export function ExpenseList({
  expenses,
  showDriver,
  actions,
}: {
  expenses: Expense[];
  showDriver: boolean;
  actions?: (e: Expense) => React.ReactNode;
}) {
  if (!expenses.length) return <p className="bk-empty-box">No expenses yet.</p>;
  return (
    <ul className="bk-rows">
      {expenses.map((e) => (
        <li
          key={e.id}
          className={"bk-row" + (e.cancelledAt ? " is-cancelled" : "")}
        >
          <div className="bk-row-main">
            <strong>{CATEGORY[e.category] ?? e.category}</strong>
            <small>
              {when(e.date)} · {time(e.createdAt)}
              {showDriver && ` · ${e.driver}`}
            </small>
            {e.note && <small>{e.note}</small>}
            {e.cancelledAt && (
              <small className="danger-text">Cancelled: {e.cancelReason}</small>
            )}
          </div>
          <div className="bk-row-side">
            <span className="bk-amount">{inr(e.amount)}</span>
            {e.hasPhoto ? (
              <a
                href={`/api/book/image?kind=photo&id=${e.id}`}
                target="_blank"
                rel="noreferrer"
                className="bk-badge"
              >
                <Paperclip size={13} aria-hidden="true" /> Bill photo
              </a>
            ) : (
              <span className="bk-badge muted">No photo</span>
            )}
            {!e.cancelledAt && actions?.(e)}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function CashList({
  entries,
  showDriver,
  actions,
}: {
  entries: CashEntry[];
  showDriver: boolean;
  actions?: (e: CashEntry) => React.ReactNode;
}) {
  if (!entries.length)
    return <p className="bk-empty-box">No advances or handovers yet.</p>;
  return (
    <ul className="bk-rows">
      {entries.map((x) => (
        <li
          key={x.id}
          className={"bk-row" + (x.cancelledAt ? " is-cancelled" : "")}
        >
          <div className="bk-row-main">
            <strong>
              {x.kind === "ADVANCE"
                ? "Advance from owner"
                : "Cash handed to owner"}
              {showDriver && ` · ${x.driver}`}
            </strong>
            <small>
              {dayAndTime(x.date, x.createdAt)}
              {x.note && ` · ${x.note}`}
            </small>
            {x.cancelledAt && (
              <small className="danger-text">Cancelled: {x.cancelReason}</small>
            )}
          </div>
          <div className="bk-row-side">
            <span
              className={
                "bk-amount " + (x.kind === "ADVANCE" ? "plus" : "minus")
              }
            >
              {x.kind === "ADVANCE" ? "+" : "−"}
              {inr(x.amount)}
            </span>
            {x.cancelledAt ? (
              <span className="bk-badge cancelled">Cancelled</span>
            ) : x.confirmedAt ? (
              <span className="bk-badge ok">
                {x.kind === "ADVANCE" ? "Given" : "Owner confirmed"}
              </span>
            ) : (
              <span className="bk-badge wait">Waiting for owner</span>
            )}
            {!x.cancelledAt && actions?.(x)}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DuePaymentList({
  payments,
  actions,
}: {
  payments: DuePaymentRow[];
  actions?: (p: DuePaymentRow) => React.ReactNode;
}) {
  if (!payments.length)
    return <p className="bk-empty-box">No due payments yet.</p>;
  return (
    <ul className="bk-rows">
      {payments.map((p) => (
        <li
          key={p.id}
          className={"bk-row" + (p.cancelledAt ? " is-cancelled" : "")}
        >
          <div className="bk-row-main">
            <strong>{p.shop}</strong>
            <small>
              {p.number} · {dayAndTime(p.date, p.createdAt)} · {p.collector}
            </small>
            {p.cancelledAt && (
              <small className="danger-text">Cancelled: {p.cancelReason}</small>
            )}
          </div>
          <div className="bk-row-side">
            <span className="bk-amount">
              {inr(Number(p.cash) + Number(p.upi))}
            </span>
            <span className="bk-pay">
              {[
                Number(p.cash) > 0 && `Cash ${inr(p.cash)}`,
                Number(p.upi) > 0 && `UPI ${inr(p.upi)}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {!p.cancelledAt && actions?.(p)}
          </div>
        </li>
      ))}
    </ul>
  );
}
