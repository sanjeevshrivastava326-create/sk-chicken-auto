import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { MONTHLY, REPORTS } from "@/lib/book/exports";
import { ExportForm } from "@/components/book/export-form";
export const metadata = { title: "Download" };
export const dynamic = "force-dynamic";

export default async function ExportPage() {
  await requireUser("bookAdmin");
  const today = businessDate();
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Download reports</h1>
      </header>
      <p className="muted">
        PDF to print or send on WhatsApp; Excel for your CA. Pick the report and
        the period.
      </p>
      <ExportForm
        reports={Object.entries(REPORTS).map(([id, label]) => ({
          id,
          label,
          monthly: MONTHLY.includes(id as never),
          noPeriod: id === "dues",
        }))}
        today={today}
      />
    </div>
  );
}
