import { currentUser } from "@/lib/session";
import { readFinance } from "@/lib/finance/queries";
import { rows, obj } from "@/components/trading/types";
import { z } from "zod";
import { TradingError } from "@/lib/trading/validation";
import { csvCell } from "@/lib/finance/csv";
export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const q = new URL(request.url).searchParams,
      resource = z
        .enum(["customer-ledger", "supplier-ledger", "trial-balance"])
        .parse(q.get("resource"));
    const data = await readFinance(user.id, resource, {
      id: q.get("id") ?? undefined,
      from: q.get("from") ? z.iso.date().parse(q.get("from")) : undefined,
      to: q.get("to") ? z.iso.date().parse(q.get("to")) : undefined,
    });
    const statement = resource.endsWith("-ledger"),
      records = statement ? rows(obj(data).entries) : rows(data),
      columns = statement
        ? [
            "date",
            "kind",
            "accountCode",
            "sourceId",
            "reason",
            "debit",
            "credit",
            "running",
          ]
        : ["code", "name", "type", "debit", "credit", "balance"];
    const content =
      "\uFEFF" +
      [
        ...(statement
          ? [
              [
                "Statement",
                obj(data).partyId,
                "From",
                obj(data).from,
                "To",
                obj(data).to,
              ],
              [
                "Opening debit balance",
                obj(data).opening,
                "Closing debit balance",
                obj(data).balance,
              ],
            ].map((r) => r.map(csvCell).join(","))
          : []),
        columns.map(csvCell).join(","),
        ...records.map((r) => columns.map((k) => csvCell(r[k])).join(",")),
      ].join("\r\n");
    return new Response(content, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="financial-report.csv"',
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof TradingError
            ? e.message
            : "Invalid financial report request",
      },
      { status: e instanceof TradingError ? e.status : 422 },
    );
  }
}
