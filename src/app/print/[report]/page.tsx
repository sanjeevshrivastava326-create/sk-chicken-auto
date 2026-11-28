import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { getSettings } from "@/lib/book/queries";
import { buildReport, isReport, periodFrom } from "@/lib/book/exports";
import { PrintButton } from "@/components/book/print-button";
export const metadata = { title: "Report" };
export const dynamic = "force-dynamic";

const inr = (v: number) =>
  "₹" +
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v);
const isDate = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const shortDate = (v: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(v + "T00:00:00Z"));
const fmt = (v: string | number, money: boolean) =>
  typeof v === "number"
    ? money
      ? inr(v)
      : new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(v)
    : isDate(v)
      ? shortDate(v)
      : v;
// Summary lines: rupees, except kg and percentages.
const fmtSummary = (k: string, v: string) =>
  /kg/i.test(k)
    ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(
        Number(v),
      ) + " kg"
    : /%/.test(k)
      ? v + "%"
      : isFinite(Number(v))
        ? (Number(v) < 0 ? "−\u00a0" : "") + inr(Math.abs(Number(v)))
        : v;

// A clean printable page: "Save as PDF" from the phone's print / share menu.
export default async function PrintReport({
  params,
  searchParams,
}: {
  params: Promise<{ report: string }>;
  searchParams: Promise<{ from?: string; to?: string; month?: string }>;
}) {
  const user = await requireUser("bookAdmin");
  const { report } = await params;
  if (!isReport(report)) notFound();
  const today = businessDate();
  const range = periodFrom(await searchParams, today);
  const [t, s] = await Promise.all([
    buildReport(report, user, range, today),
    getSettings(),
  ]);
  return (
    <main className="print-page">
      <div className="print-bar no-print">
        <PrintButton />
        <Link href="/export" className="button">
          Back
        </Link>
      </div>
      <header className="print-head">
        <div>
          <strong>{s.businessName}</strong>
          {s.address && <span>{s.address}</span>}
        </div>
        <div>
          <h1>{t.title}</h1>
          <span>{t.period}</span>
        </div>
      </header>
      {t.summary && (
        <dl className="print-summary">
          {t.summary.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{fmtSummary(k, v)}</dd>
            </div>
          ))}
        </dl>
      )}
      <table className="print-table">
        <thead>
          <tr>
            {t.columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {t.rows.length ? (
            t.rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className={typeof v === "number" ? "num" : ""}>
                    {fmt(v, !!t.money?.includes(j))}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={t.columns.length}>Nothing in this period.</td>
            </tr>
          )}
        </tbody>
        {t.totals && (
          <tfoot>
            <tr>
              {t.totals.map((v, j) => (
                <td key={j} className={typeof v === "number" ? "num" : ""}>
                  {fmt(v, !!t.money?.includes(j))}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      <p className="print-foot">
        Printed{" "}
        {new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
      </p>
    </main>
  );
}
