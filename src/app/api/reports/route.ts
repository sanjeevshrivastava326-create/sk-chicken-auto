import { currentUser } from "@/lib/session";
import { readReport } from "@/lib/reporting/service";
import { reportCsv, reportHtml } from "@/lib/reporting/export";
import { htmlPdf } from "@/lib/finance/pdf";
import { TradingError } from "@/lib/trading/validation";
import { z } from "zod";
import { rows } from "@/components/trading/types";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const q = new URL(req.url).searchParams;
    const report = await readReport(user.id, q.get("report") ?? "dashboard", {
      preset: q.get("preset") ?? "today",
      from: q.get("from") ?? undefined,
      to: q.get("to") ?? undefined,
    });
    const format = q.get("format");
    const headers = {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    };
    if (format === "csv")
      return new Response(reportCsv(report), {
        headers: {
          ...headers,
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="sk-chicken-report.csv"',
        },
      });
    if (format === "pdf") {
      if (rows(report.rows).length > 500)
        return Response.json(
          { error: "PDF limit500 rows; narrow date range or use CSV." },
          { status: 422 },
        );
      const pdf = await htmlPdf(reportHtml(report));
      return new Response(new Uint8Array(pdf), {
        headers: {
          ...headers,
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="sk-chicken-report.pdf"',
        },
      });
    }
    if (format)
      return Response.json({ error: "Unknown export format" }, { status: 422 });
    return Response.json(report, { headers });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof TradingError || e instanceof z.ZodError
            ? e.message
            : "Report unavailable; retry or narrow the date range",
      },
      {
        status:
          e instanceof TradingError
            ? e.status
            : e instanceof z.ZodError
              ? 422
              : 503,
      },
    );
  }
}
