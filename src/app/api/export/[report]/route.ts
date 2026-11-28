import { currentUser } from "@/lib/session";
import { can } from "@/lib/permissions";
import { businessDate } from "@/lib/trading/math";
import { getSettings } from "@/lib/book/queries";
import { buildReport, isReport, periodFrom, toCsv } from "@/lib/book/exports";
export const runtime = "nodejs";

// Excel download (CSV) of one report, for the owner / accountant.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ report: string }> },
) {
  const user = await currentUser();
  if (!user || !can(user.role, "bookAdmin"))
    return new Response("Not allowed", { status: 403 });
  const { report } = await params;
  if (!isReport(report)) return new Response("Unknown report", { status: 404 });
  const q = new URL(request.url).searchParams;
  const today = businessDate();
  const range = periodFrom(
    { from: q.get("from"), to: q.get("to"), month: q.get("month") },
    today,
  );
  const [table, settings] = await Promise.all([
    buildReport(report, user, range, today),
    getSettings(),
  ]);
  const name = `sk-chicken-${report}-${table.period.replace(/[^0-9a-z-]+/gi, "_")}.csv`;
  return new Response(toCsv(table, settings.businessName), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
