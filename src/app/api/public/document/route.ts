import { readDocumentToken } from "@/lib/integrations/documents";
import { readFinance } from "@/lib/finance/queries";
import { invoicePdf, htmlPdf } from "@/lib/finance/pdf";
import { rows } from "@/components/trading/types";
import { allow } from "@/lib/integrations/rate-limit";
import { db } from "@/lib/db";
import { SYSTEM_GATEWAY_USER } from "@/lib/integrations/payments/service";
export const runtime = "nodejs";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const pdf = (buffer: Buffer | Uint8Array, name: string) =>
  new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });

// Customer document link from a WhatsApp message. The signed, expiring token
// names exactly one posted invoice or one customer statement; nothing else.
export async function GET(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "direct";
  if (!allow("public-doc:" + ip, 30))
    return Response.json({ error: "Rate limited" }, { status: 429 });
  const t = readDocumentToken(
    new URL(request.url).searchParams.get("token") ?? "",
  );
  if (!t)
    return Response.json({ error: "Link invalid or expired" }, { status: 404 });
  if (t.kind === "rcpt" || t.kind === "shop")
    return Response.json({ error: "Document unavailable" }, { status: 404 });
  try {
    if (t.kind === "inv") {
      // Reads through the existing invoice projection as the non-login system identity.
      const invoice = rows(
        await readFinance(SYSTEM_GATEWAY_USER, "invoices", { id: t.id }),
      )[0];
      if (!invoice || invoice.status !== "POSTED")
        return Response.json(
          { error: "Document unavailable" },
          { status: 404 },
        );
      return pdf(await invoicePdf(invoice), "invoice.pdf");
    }
    const customer = await db.customer.findUnique({ where: { id: t.id } });
    if (!customer)
      return Response.json({ error: "Document unavailable" }, { status: 404 });
    const open = await db.$queryRaw<
      { number: string; date: string; dueDate: string; open: string }[]
    >`SELECT b.number,b.date,i."dueDate",(b.total-b.credited-b.paid)::text open FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id WHERE b."customerId"=${customer.id} AND b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 ORDER BY b.date`;
    const total = open.reduce((s, r) => s + Number(r.open), 0).toFixed(2);
    const body = open
      .map(
        (r) =>
          `<tr><td>${esc(r.number)}</td><td>${esc(r.date)}</td><td>${esc(r.dueDate)}</td><td>${esc(r.open)}</td></tr>`,
      )
      .join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><style>body{font:12px Arial;color:#173f32;margin:24px}table{border-collapse:collapse;width:100%}th,td{padding:6px;border-bottom:1px solid #ccc;text-align:left}</style></head><body><h1>SK Chicken - customer statement</h1><p>${esc(customer.name)} (${esc(customer.code)})</p><p>Generated ${esc(new Date().toISOString().slice(0, 10))}. Open posted invoices; amounts in INR.</p><table><thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th>Outstanding</th></tr></thead><tbody>${body}</tbody></table><p><strong>Total outstanding INR ${esc(total)}</strong></p></body></html>`;
    return pdf(await htmlPdf(html), "statement.pdf");
  } catch {
    return Response.json(
      { error: "Document temporarily unavailable" },
      { status: 503 },
    );
  }
}
