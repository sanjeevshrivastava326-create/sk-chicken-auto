import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import {
  absentDays,
  linkableLogins,
  listSalaryEntries,
  listStaff,
  salaryMonths,
} from "@/lib/book/queries";
import { count, inr, when } from "@/lib/format";
import { CancelControl } from "@/components/book/forms";
import { SalaryEntryForm, StaffForm } from "@/components/book/payroll-forms";
import { ROLE_LABEL, SALARY_LABEL } from "@/lib/book/labels";
export const metadata = { title: "Staff" };
export const dynamic = "force-dynamic";

const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(m + "-01T00:00:00Z"),
  );
const shift = (m: string, by: number) => {
  const d = new Date(m + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};

export default async function StaffDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  await requireUser("bookAdmin");
  const { id } = await params;
  const today = businessDate();
  const thisMonth = today.slice(0, 7);
  const sp = await searchParams;
  const month =
    sp.month &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) &&
    sp.month <= thisMonth
      ? sp.month
      : thisMonth;
  const [[s], [m], entries, absent, logins] = await Promise.all([
    listStaff(today, { id }),
    salaryMonths(month, { staffId: id }),
    listSalaryEntries(id, month),
    absentDays(id, month),
    linkableLogins(),
  ]);
  if (!s) notFound();
  const balance = Number(m?.balance ?? 0);
  return (
    <div className="bk-page narrow">
      <Link href="/staff" className="bk-back">
        <ChevronLeft size={16} aria-hidden="true" /> Staff &amp; salary
      </Link>
      <header className="bk-title-row">
        <h1>{s.name}</h1>
        <span className="bk-badge muted">{ROLE_LABEL[s.role] ?? s.role}</span>
      </header>

      <nav className="bk-month-nav" aria-label="Month">
        <Link href={`/staff/${id}?month=${shift(month, -1)}`}>‹ Previous</Link>
        <strong>{monthName(month)}</strong>
        {month < thisMonth ? (
          <Link href={`/staff/${id}?month=${shift(month, 1)}`}>Next ›</Link>
        ) : (
          <span aria-hidden="true" />
        )}
      </nav>

      <dl className="bk-sum wide">
        <div>
          <dt>Monthly salary</dt>
          <dd>{inr(m?.salary ?? s.monthlySalary)}</dd>
        </div>
        <div>
          <dt>
            Absent {count(m?.absentDays ?? 0, "day")} × {inr(s.absentCut)}
          </dt>
          <dd>− {inr(m?.absentCut ?? 0)}</dd>
        </div>
        <div>
          <dt>Bonus / extra</dt>
          <dd>+ {inr(m?.bonus ?? 0)}</dd>
        </div>
        <div>
          <dt>Salary taken</dt>
          <dd>− {inr(m?.advances ?? 0)}</dd>
        </div>
        <div>
          <dt>Cut from salary</dt>
          <dd>− {inr(m?.deductions ?? 0)}</dd>
        </div>
        <div>
          <dt>Already paid</dt>
          <dd>− {inr(m?.paid ?? 0)}</dd>
        </div>
        <div className={balance < 0 ? "warn" : "accent"}>
          <dt>{balance < 0 ? "Taken more than salary" : "Left to pay"}</dt>
          <dd>{inr(Math.abs(balance))}</dd>
        </div>
      </dl>
      <p className="muted">
        Absent this month: {count(absent.length, "day")}
        {absent.length > 0 &&
          ` (${absent.map((d) => Number(d.slice(8))).join(", ")})`}
        .{" "}
        {Number(s.absentCut) > 0
          ? `${inr(s.absentCut)} is cut for each absent day.`
          : "No cut for absent days (set one in Edit details)."}{" "}
        Salary for {monthName(month)} is due on 10 {monthName(shift(month, 1))}.
      </p>

      <section className="bk-section" aria-labelledby="add-entry">
        <h2 id="add-entry">Add salary taken, cut, bonus or payment</h2>
        <SalaryEntryForm staffId={id} month={month} balance={balance} />
      </section>

      <section className="bk-section" aria-labelledby="entries">
        <h2 id="entries">Entries in {monthName(month)}</h2>
        {entries.length ? (
          <ul className="bk-rows">
            {entries.map((e) => (
              <li
                key={e.id}
                className={"bk-row" + (e.cancelledAt ? " is-cancelled" : "")}
              >
                <div className="bk-row-main">
                  <strong>{SALARY_LABEL[e.kind] ?? e.kind}</strong>
                  <small>
                    {when(e.date)}
                    {e.note && ` · ${e.note}`}
                  </small>
                  {e.cancelledAt && (
                    <small className="danger-text">
                      Cancelled: {e.cancelReason}
                    </small>
                  )}
                </div>
                <div className="bk-row-side">
                  <span
                    className={
                      "bk-amount " + (e.kind === "BONUS" ? "plus" : "minus")
                    }
                  >
                    {e.kind === "BONUS" ? "+" : "−"}
                    {inr(e.amount)}
                  </span>
                  {!e.cancelledAt && (
                    <CancelControl
                      type="cancelSalaryEntry"
                      id={e.id}
                      what="entry"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No entries this month.</p>
        )}
      </section>

      <section className="bk-section" aria-labelledby="details">
        <details className="bk-more">
          <summary id="details">Edit details</summary>
          <StaffForm
            logins={
              s.userId && s.login
                ? [{ id: s.userId, name: s.login }, ...logins]
                : logins
            }
            initial={{
              id: s.id,
              name: s.name,
              role: s.role,
              mobile: s.mobile,
              monthlySalary: s.monthlySalary,
              absentCut: s.absentCut,
              joinedOn: s.joinedOn,
              userId: s.userId ?? "",
              active: s.active,
            }}
          />
        </details>
      </section>
    </div>
  );
}
