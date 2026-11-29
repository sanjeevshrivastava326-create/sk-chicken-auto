import Link from "next/link";
import { Plus } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listTraders } from "@/lib/book/queries";
import { count, inr } from "@/lib/format";
import { TraderForm } from "@/components/book/trader-forms";
export const metadata = { title: "Traders" };
export const dynamic = "force-dynamic";

export default async function Traders({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  await requireUser("bookAdmin");
  const sp = await searchParams;
  const traders = await listTraders();
  const owed = traders.reduce((s, t) => s + Math.max(Number(t.due), 0), 0);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Traders</h1>
          <p className="muted">
            A trader takes chicken for several shops. Each shop gets its own
            receipt; the trader gets one bill and pays once.
          </p>
        </div>
        <Link href="/traders?new=1" className="button primary" scroll={false}>
          <Plus size={17} aria-hidden="true" /> Add trader
        </Link>
      </header>
      {sp.new && (
        <section className="bk-card" aria-labelledby="new-trader">
          <h2 id="new-trader">Add a trader</h2>
          <TraderForm />
        </section>
      )}
      <p className="bk-totals-line">
        <span>{count(traders.length, "trader")}</span>
        <span className={owed > 0 ? "warn" : ""}>Total due {inr(owed)}</span>
      </p>
      {traders.length ? (
        <ul className="bk-rows">
          {traders.map((t) => (
            <li key={t.id}>
              <Link
                href={`/traders/${t.id}`}
                className={"bk-row link" + (t.active ? "" : " is-cancelled")}
              >
                <div className="bk-row-main">
                  <strong>{t.name}</strong>
                  <small>
                    {t.mobile} · {count(t.shops, "shop")}
                    {t.weeklyBill && " · weekly bill"}
                    {!t.active && " · inactive"}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span
                    className={"bk-amount" + (Number(t.due) > 0 ? " due" : "")}
                  >
                    {Number(t.due) > 0 ? `Due ${inr(t.due)}` : "No due"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-empty-box">
          No traders yet. Add one, then put his shops under him.
        </p>
      )}
    </div>
  );
}
