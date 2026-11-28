import { notFound } from "next/navigation";
import { readDocumentToken } from "@/lib/integrations/documents";
import { getSettings, shopStatement } from "@/lib/book/queries";
import { inr, when } from "@/lib/format";
import { ReceiptBrand, ReceiptFooter } from "@/components/book/receipt-brand";
export const metadata = { title: "Statement" };
export const dynamic = "force-dynamic";

// Opened by a shop from a WhatsApp link the owner shared. The signed,
// expiring token names one shop; the page shows only that shop's own
// receipts, payments and current due, and how to pay.
export default async function PublicStatement({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const t = readDocumentToken(decodeURIComponent((await params).token));
  if (!t || t.kind !== "shop") notFound();
  const [st, settings] = await Promise.all([
    shopStatement(t.id),
    getSettings(),
  ]);
  if (!st) notFound();
  const lines = st.lines.filter((l) => !l.cancelled).slice(0, 60);
  return (
    <main className="bk-public">
      <article className="bk-receipt" data-rc={settings.theme}>
        <ReceiptBrand s={settings} />
        <header>
          <div>
            <p className="eyebrow">Statement</p>
            <h1>{st.shop.name}</h1>
          </div>
        </header>
        <dl className="bk-sum wide">
          <div className={Number(st.shop.due) > 0 ? "warn" : ""}>
            <dt>Total due now</dt>
            <dd>{inr(st.shop.due)}</dd>
          </div>
        </dl>
        {lines.length ? (
          <div className="bk-table-wrap">
            <table className="bk-day-table">
              <caption className="sr-only">Receipts and payments</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Detail</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Balance</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key}>
                    <th scope="row">{when(l.date)}</th>
                    <td>
                      {l.kind === "RECEIPT"
                        ? `${l.number} · ${l.detail.split(" · ")[0]}`
                        : `${l.number} · Paid`}
                    </td>
                    <td>
                      {l.kind === "RECEIPT"
                        ? inr(l.charge)
                        : `− ${inr(l.paid)}`}
                    </td>
                    <td>{inr(l.balance ?? "0")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">No receipts yet.</p>
        )}
        <ReceiptFooter
          s={settings}
          due={Number(st.shop.due)}
          note={`${st.shop.name} due`}
        />
      </article>
      <p className="muted bk-public-foot">
        Something wrong? Call {settings.businessName}
        {settings.phone && ` on ${settings.phone}`}.
      </p>
    </main>
  );
}
