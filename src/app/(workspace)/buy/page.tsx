import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { shift } from "@/lib/reporting/periods";
import { listPurchases, supplierNames } from "@/lib/book/queries";
import { inr, quantity, when } from "@/lib/format";
import { PurchaseForm } from "@/components/book/purchase-form";
import { CancelControl } from "@/components/book/forms";
import { EditLink, EditingNote } from "@/components/book/edit-link";
export const metadata = { title: "Purchases" };
export const dynamic = "force-dynamic";

export default async function Purchases({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireUser("bookAdmin");
  const editId = (await searchParams).edit;
  const today = businessDate();
  const [rows, suppliers] = await Promise.all([
    listPurchases({ from: shift(today, -30), to: today }),
    supplierNames(),
  ]);
  const live = rows.filter((r) => !r.cancelledAt);
  const editing = live.find((r) => r.id === editId);
  const todayKg = live
    .filter((r) => r.date === today)
    .reduce((t, r) => t + Number(r.kg), 0);
  const owed = live.reduce((t, r) => t + Number(r.due), 0);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Purchases</h1>
      </header>
      <p className="bk-totals-line">
        <span>Bought today {quantity(String(todayKg))} kg</span>
        {owed > 0 && <span>Still to pay suppliers {inr(owed)}</span>}
      </p>
      <section className="bk-section" aria-labelledby="new-purchase">
        <h2 id="new-purchase">{editing ? `Edit ${editing.number}` : "Chicken bought"}</h2>
        {editing && <EditingNote what="purchase" back="/buy" />}
        <PurchaseForm
          key={editing?.id ?? "new"}
          suppliers={suppliers}
          edit={editing}
        />
      </section>
      <section className="bk-section" aria-labelledby="recent">
        <h2 id="recent">Last 30 days</h2>
        {rows.length ? (
          <ul className="bk-rows">
            {rows.map((r) => (
              <li
                key={r.id}
                className={"bk-row" + (r.cancelledAt ? " is-cancelled" : "")}
              >
                <div className="bk-row-main">
                  <strong>{r.supplier}</strong>
                  <small>
                    {r.number} · {when(r.date)}
                    {r.birds ? ` · ${r.birds} birds` : ""}
                  </small>
                  <small>
                    {quantity(r.kg)} kg × ₹{r.rate}
                    {r.note && ` · ${r.note}`}
                  </small>
                  {r.cancelledAt && (
                    <small className="danger-text">
                      Cancelled: {r.cancelReason}
                    </small>
                  )}
                </div>
                <div className="bk-row-side">
                  <span className="bk-amount">{inr(r.amount)}</span>
                  {!r.cancelledAt && Number(r.due) > 0 && (
                    <span className="bk-pay later">To pay {inr(r.due)}</span>
                  )}
                  {!r.cancelledAt && <EditLink href={`/buy?edit=${r.id}`} />}
                  {!r.cancelledAt && (
                    <CancelControl
                      type="cancelPurchase"
                      id={r.id}
                      what="purchase"
                    />
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No purchases yet.</p>
        )}
      </section>
    </div>
  );
}
