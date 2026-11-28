import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import {
  absencesBetween,
  linkableLogins,
  listStaff,
  salaryMonths,
} from "@/lib/book/queries";
import { count, inr, when } from "@/lib/format";
import {
  AbsentToggle,
  AttendanceCell,
  StaffForm,
} from "@/components/book/payroll-forms";
import { ROLE_LABEL } from "@/lib/book/labels";
export const metadata = { title: "Staff & salary" };
export const dynamic = "force-dynamic";

const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
/** Monday of the week that contains this day. */
const mondayOf = (d: string) =>
  addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7));
const dayHead = (d: string) =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(d + "T00:00:00Z"));
const monthName = (m: string) =>
  new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(
    new Date(m + "-01T00:00:00Z"),
  );

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; new?: string; week?: string }>;
}) {
  await requireUser("bookAdmin");
  const today = businessDate();
  const sp = await searchParams;
  const day =
    sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= today
      ? sp.date
      : today;
  const month = day.slice(0, 7);
  const prevD = new Date(month + "-01T00:00:00Z");
  prevD.setUTCMonth(prevD.getUTCMonth() - 1);
  const prev = prevD.toISOString().slice(0, 7);
  // Week grid: everyone × 7 days, this week by default.
  const weekStart = mondayOf(
    sp.week && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) && sp.week <= today
      ? sp.week
      : today,
  );
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const [staff, sheets, logins, prevSheets, weekAbsent] = await Promise.all([
    listStaff(day),
    salaryMonths(month),
    linkableLogins(),
    salaryMonths(prev),
    absencesBetween(weekDays[0], weekDays[6]),
  ]);
  const prevDue = prevSheets.reduce(
    (t, m) => t + Math.max(Number(m.balance), 0),
    0,
  );
  const sheet = new Map(sheets.map((s) => [s.staffId, s]));
  const working = staff.filter((s) => s.active);
  const absent = working.filter((s) => s.absentToday).length;
  const toPay = working.reduce(
    (t, s) => t + Math.max(Number(sheet.get(s.id)?.balance ?? 0), 0),
    0,
  );
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <h1>Staff &amp; salary</h1>
      </header>
      <p className="bk-totals-line">
        <span>{count(working.length, "person", "people")} working</span>
        <span>
          {monthName(month)} salary left to pay {inr(toPay)}
        </span>
      </p>

      {today.slice(0, 7) === month &&
        Number(today.slice(8)) <= 10 &&
        prevDue > 0 && (
          <p className="bk-notice" role="status">
            {monthName(prev)} salary is due on 10 {monthName(month)}:{" "}
            <strong>{inr(prevDue)}</strong> still to pay.{" "}
            <Link href={`/staff?date=${prev}-01`}>See {monthName(prev)}</Link>
          </p>
        )}

      <section className="bk-section" aria-labelledby="attendance">
        <div className="bk-section-head">
          <h2 id="attendance">
            Attendance · {day === today ? "today" : when(day)}
          </h2>
          <form className="bk-date-pick" method="get">
            <label>
              <span className="sr-only">Day</span>
              <input type="date" name="date" defaultValue={day} max={today} />
            </label>
            <button>Show</button>
          </form>
        </div>
        <p className="muted">
          Everyone is present unless you mark them absent.
          {absent > 0 && ` ${count(absent, "person", "people")} absent.`}
        </p>
        {working.length ? (
          <ul className="bk-rows">
            {working.map((s) => (
              <li key={s.id} className="bk-row">
                <div className="bk-row-main">
                  <strong>{s.name}</strong>
                  <small>{ROLE_LABEL[s.role] ?? s.role}</small>
                </div>
                <div className="bk-row-side">
                  <AbsentToggle
                    staffId={s.id}
                    name={s.name}
                    date={day}
                    absent={s.absentToday}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No staff yet. Add them below.</p>
        )}
      </section>

      {working.length > 0 && (
        <section className="bk-section" aria-labelledby="week">
          <div className="bk-week-nav">
            <Link href={`/staff?week=${addDays(weekStart, -7)}`}>
              ‹ Earlier
            </Link>
            <h2 id="week">
              Week of{" "}
              {new Intl.DateTimeFormat("en-IN", {
                day: "numeric",
                month: "short",
                timeZone: "UTC",
              }).format(new Date(weekStart + "T00:00:00Z"))}
            </h2>
            {addDays(weekStart, 7) <= today ? (
              <Link href={`/staff?week=${addDays(weekStart, 7)}`}>Later ›</Link>
            ) : (
              <span aria-hidden="true" />
            )}
          </div>
          <p className="muted">
            Tap a day to correct it. P = present, A = absent.
          </p>
          <div className="bk-week-wrap">
            <table className="bk-week">
              <caption className="sr-only">Attendance for the week</caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  {weekDays.map((d) => (
                    <th key={d} scope="col" aria-label={dayHead(d)}>
                      {dayHead(d).split(" ")[0]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {working.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">
                      <Link href={`/staff/${p.id}`}>{p.name}</Link>
                    </th>
                    {weekDays.map((d) => (
                      <td key={d}>
                        {d > today || d < p.joinedOn ? (
                          <span className="bk-day-off" aria-label="Not counted">
                            –
                          </span>
                        ) : (
                          <AttendanceCell
                            staffId={p.id}
                            name={p.name}
                            date={d}
                            label={d.slice(8)}
                            absent={weekAbsent.has(p.id + "|" + d)}
                          />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {staff.length > 0 && (
        <section className="bk-section" aria-labelledby="salary">
          <h2 id="salary">Salary · {monthName(month)}</h2>
          <ul className="bk-driver-cards">
            {staff.map((s) => {
              const m = sheet.get(s.id);
              return (
                <li key={s.id}>
                  <Link
                    href={`/staff/${s.id}?month=${month}`}
                    className={
                      "bk-driver-card" + (s.active ? "" : " is-cancelled")
                    }
                  >
                    <div className="bk-driver-top">
                      <strong>
                        {s.name}
                        {!s.active && " (left)"}
                      </strong>
                      <ChevronRight size={16} aria-hidden="true" />
                    </div>
                    <dl>
                      <div>
                        <dt>Salary</dt>
                        <dd>{inr(s.monthlySalary)}</dd>
                      </div>
                      <div>
                        <dt>Absent</dt>
                        <dd>
                          {count(m?.absentDays ?? 0, "day")}
                          {Number(m?.absentCut ?? 0) > 0 &&
                            ` (−${inr(m!.absentCut)})`}
                        </dd>
                      </div>
                      <div>
                        <dt>Taken + cut</dt>
                        <dd>
                          {inr(
                            Number(m?.advances ?? 0) +
                              Number(m?.deductions ?? 0),
                          )}
                        </dd>
                      </div>
                      <div className="accent">
                        <dt>Left to pay</dt>
                        <dd>{inr(m?.balance ?? s.monthlySalary)}</dd>
                      </div>
                    </dl>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="bk-section" aria-labelledby="add-staff">
        <details className="bk-more" open={!staff.length || !!sp.new}>
          <summary id="add-staff">Add staff</summary>
          <StaffForm logins={logins} />
        </details>
      </section>
    </div>
  );
}
