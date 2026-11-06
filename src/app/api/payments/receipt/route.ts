import { currentUser } from "@/lib/session";
import { readPayments } from "@/lib/payments/queries";
import { htmlPdf } from "@/lib/finance/pdf";
import { rows, str, obj } from "@/components/trading/types";
import { TradingError } from "@/lib/trading/validation";
const escape = (v: unknown) =>
  str(v).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 80)
      return Response.json({ error: "Payment ID required" }, { status: 422 });
    const p = rows(await readPayments(user.id, "payments", { id }))[0];
    if (!p)
      return Response.json({ error: "Payment not found" }, { status: 404 });
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>@page{size:A4;margin:18mm}body{font:14px Arial;color:#173f32}h1{font-size:26px}table{border-collapse:collapse;width:100%}td,th{padding:10px;border-bottom:1px solid #ccc;text-align:left}p{overflow-wrap:anywhere}section{margin-top:22px}</style></head><body><h1>SK Chicken</h1><h2>${p.status === "VERIFIED" ? "Payment receipt" : "Payment acknowledgement"}</h2><p><strong>${escape(p.status)}</strong> | ${escape(p.reference)}</p><p>Customer: ${escape(p.customer)}</p><p>Collected by: ${escape(p.collector)} | Date: ${escape(p.date)}</p><p>Method: ${escape(p.method)} | Amount INR ${escape(p.amount)}</p><p>Allocated INR ${escape(p.allocated)} | Unallocated advance INR ${escape(p.advance)} | Refunded INR ${escape(p.refunded)}</p><p>${p.status === "VERIFIED" ? "Verified customer funds; this is not a tax invoice." : "Not evidence of confirmed funds. Pending entries do not reduce invoice outstanding."}</p><section><h3>Cash count</h3><table><thead><tr><th>Denomination INR</th><th>Count</th></tr></thead><tbody>${rows(
      p.denominations,
    )
      .map(
        (n) =>
          `<tr><td>${escape(n.value)}</td><td>${escape(n.count)}</td></tr>`,
      )
      .join(
        "",
      )}</tbody></table></section><section><h3>Invoice allocations</h3><table><thead><tr><th>Invoice</th><th>Amount INR</th><th>Status</th></tr></thead><tbody>${rows(
      p.allocations,
    )
      .map(
        (a) =>
          `<tr><td>${escape(a.number)}</td><td>${escape(a.amount)}</td><td>${a.reversed ? "Reversed" : "Active"}</td></tr>`,
      )
      .join(
        "",
      )}</tbody></table></section><p>Verification reference: ${escape(obj(p.decision).id || "Pending")}</p><p>Generated from retained payment history. Custody shortages never modify this customer receipt.</p></body></html>`;
    const data = await htmlPdf(html);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="payment.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof TradingError
            ? e.message
            : "Payment document unavailable; retry after checking the PDF browser",
      },
      { status: e instanceof TradingError ? e.status : 503 },
    );
  }
}
