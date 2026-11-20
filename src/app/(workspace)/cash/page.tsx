import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { driverSummaries, isAdmin, listCash } from "@/lib/book/queries";
import { inr } from "@/lib/format";
import { CashList } from "@/components/book/lists";
import { CancelControl, CashForm } from "@/components/book/forms";
export const metadata = { title: "My cash" };
export const dynamic = "force-dynamic";

export default async function Cash() {
  const user = await requireUser("book");
  if (isAdmin(user.role)) redirect("/drivers");
  const [[me], entries] = await Promise.all([
    driverSummaries({ driverId: user.id }),
    listCash(user, { limit: 100 }),
  ]);
  const inHand = Number(me?.cashInHand ?? 0);
  const pending = Number(me?.pendingHandover ?? 0);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>My cash</h1>
      </header>
      <section className="bk-cash-hero" aria-label="Cash in hand">
        <span>Cash in hand</span>
        <strong>{inr(inHand)}</strong>
        {pending > 0 && (
          <small>
            {inr(pending)} handed over, waiting for the owner to confirm
          </small>
        )}
      </section>
      <dl className="bk-sum wide">
        <div>
          <dt>Advances</dt>
          <dd>+{inr(me?.advances ?? 0)}</dd>
        </div>
        <div>
          <dt>Cash collected</dt>
          <dd>+{inr(me?.cashCollected ?? 0)}</dd>
        </div>
        <div>
          <dt>Expenses</dt>
          <dd>−{inr(me?.expenses ?? 0)}</dd>
        </div>
        <div>
          <dt>Handed to owner</dt>
          <dd>−{inr(me?.handedOver ?? 0)}</dd>
        </div>
      </dl>
      <section className="bk-card" aria-labelledby="give">
        <h2 id="give">Hand over cash to the owner</h2>
        <p className="muted">The owner confirms after counting it.</p>
        <CashForm
          kind="handover"
          max={Math.max(inHand - pending, 0)}
          label="Amount (₹)"
        />
      </section>
      <section className="bk-section">
        <h2>History</h2>
        <CashList
          entries={entries}
          showDriver={false}
          actions={(x) =>
            x.kind === "HANDOVER" && !x.confirmedAt ? (
              <CancelControl type="cancelCash" id={x.id} what="handover" />
            ) : null
          }
        />
      </section>
    </div>
  );
}
