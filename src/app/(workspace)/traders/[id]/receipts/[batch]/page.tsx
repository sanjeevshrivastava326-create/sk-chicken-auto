import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getSettings, listTraders, traderReceipt } from "@/lib/book/queries";
import { waNumber } from "@/lib/book/share";
import { BillShare, type Bill } from "@/components/book/bill-share";
import { DeleteTraderReceipt } from "@/components/book/trader-forms";
import { EditLink } from "@/components/book/edit-link";
import { inr, quantity, when } from "@/lib/format";
export const metadata = { title: "Trader receipt" };
export const dynamic = "force-dynamic";

export default async function TraderReceiptPage({
  params,
}: {
  params: Promise<{ id: string; batch: string }>;
}) {
  await requireUser("bookAdmin");
  const { id, batch } = await params;
  if (!/^T\d{5,}$/.test(batch)) notFound();
  const [r, [trader], settings] = await Promise.all([
    traderReceipt(batch),
    listTraders({ id }),
    getSettings(),
  ]);
  if (!r || !trader || r.traderId !== id) notFound();
  const bill: Bill = {
    number: batch,
    title: "Bill",
    business: settings.businessName,
    tagline: settings.tagline,
    terms: settings.paymentTerms,
    address: settings.address,
    phone: settings.phone,
    billDate: r.date,
    party: trader.name,
    shopColumn: true,
    shopHead: "DELIVERED AT",
    subtotal: r.total,
    lines: r.lines.map((l) => ({
      date: r.date,
      shop: l.deliveredAt,
      birds: l.birds,
      kg: l.kg,
      rate: l.rate,
      amount: l.amount,
    })),
    previous: r.previous,
    payments: r.payments.map((p) => ({ date: p.date, label: p.label, amount: p.amount })),
    total: r.balance,
    upiId: settings.upiId,
    phoneTo: waNumber(trader.whatsapp || trader.mobile),
  };
  const birds = r.lines.reduce((a, l) => a + (l.birds ?? 0), 0);
  const kg = r.lines.reduce((a, l) => a + Number(l.kg), 0);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>
            Bill no. {batch} · {trader.name}
          </h1>
          <p className="muted">
            {when(r.date)} · {r.lines.length} shop{r.lines.length === 1 ? "" : "s"}
            {birds > 0 && ` · ${birds} birds`} · {quantity(kg)} kg
            {r.deleted && ` · Deleted: ${r.deleted.reason}`}
          </p>
        </div>
        <div className="action-row">
          <Link className="button" href={`/traders/${id}`}>
            Back to trader
          </Link>
        </div>
      </header>

      <section className="bk-section" aria-labelledby="tr-lines">
        <h2 id="tr-lines">Deliveries</h2>
        <ul className="bk-rows">
          {r.lines.map((l) => (
            <li key={l.id}>
              <Link href={`/receipts/${l.id}`} className="bk-row link">
                <div className="bk-row-main">
                  <strong>Delivered at {l.deliveredAt}</strong>
                  <small>
                    {l.birds ? `${l.birds} birds · ` : ""}
                    {Number(l.kg)} kg × ₹{l.rate} · {l.number}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className="bk-amount">{inr(l.amount)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <dl className="bk-trader-sum">
          <div>
            <dt>Total for all shops</dt>
            <dd>{inr(r.total)}</dd>
          </div>
          <div>
            <dt>Previous balance</dt>
            <dd>{inr(r.previous)}</dd>
          </div>
          {r.payments.map((p) => (
            <div key={p.id + p.label}>
              <dt>Received ({p.label === "UPI" ? "UPI" : "cash"})</dt>
              <dd>− {inr(p.amount)}</dd>
            </div>
          ))}
          <div className={Number(r.balance) > 0 ? "warn" : ""}>
            <dt>Balance</dt>
            <dd>{inr(r.balance)}</dd>
          </div>
        </dl>
      </section>

      {!r.deleted && (
        <>
          <section className="bk-share-card" aria-label="Send bill">
            <p>
              <strong>Send bill {batch} to {trader.name}</strong>
            </p>
            <BillShare bill={bill} />
          </section>
          <section className="bk-section action-row">
            <EditLink href={`/traders/${id}/receipts/new?edit=${batch}`} />
            <DeleteTraderReceipt batch={batch} />
          </section>
        </>
      )}
    </div>
  );
}
