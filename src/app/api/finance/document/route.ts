import { currentUser } from "@/lib/session";
import { readFinance } from "@/lib/finance/queries";
import { invoicePdf } from "@/lib/finance/pdf";
import { rows } from "@/components/trading/types";
import { TradingError } from "@/lib/trading/validation";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const id = new URL(request.url).searchParams.get("id");
    if (!id || id.length > 80)
      return Response.json({ error: "Invoice ID required" }, { status: 422 });
    const list = rows(await readFinance(user.id, "invoices", { id }));
    if (!list[0])
      return Response.json({ error: "Invoice not found" }, { status: 404 });
    const buffer = await invoicePdf(list[0]);
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="invoice.pdf"',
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
            : "PDF generation unavailable. Check the configured local browser and retry.",
      },
      { status: e instanceof TradingError ? e.status : 503 },
    );
  }
}
