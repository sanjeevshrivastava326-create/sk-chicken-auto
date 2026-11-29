import Link from "next/link";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { weekOf, weeklyParties } from "@/lib/book/queries";
import { inr } from "@/lib/format";
export const metadata = { title: "Weekly bills" };
export const dynamic = "force-dynamic";

const short = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso + "T00:00:00Z"));

export default async function WeeklyBills({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  await requireUser("bookAdmin");
  const last = (await searchParams).week !== "this";
  const { from, to } = weekOf(businessDate(), last ? -1 : 0);
  const parties = await weeklyParties(from, to);
  const q = last ? "?week=last" : "";
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Weekly bills</h1>
          <p className="muted">
            Parties who pay weekly. Turn on &quot;Pays weekly&quot; in a shop or
            trader&apos;s details to add them here. Any shop can still get a
            bill for any dates from its own page.
          </p>
        </div>
      </header>
      <nav className="segmented" aria-label="Week">
        <Link href="/bills" aria-current={last ? "true" : undefined}>
          Last week
        </Link>
        <Link href="/bills?week=this" aria-current={!last ? "true" : undefined}>
          This week
        </Link>
      </nav>
      <p className="bk-totals-line">
        <span>
          {short(from)} – {short(to)}
        </span>
        <span>
          Chicken delivered{" "}
          {inr(parties.reduce((s, p) => s + Number(p.week), 0))}
        </span>
      </p>
      {parties.length ? (
        <ul className="bk-rows">
          {parties.map((p) => (
            <li key={p.kind + p.id}>
              <Link
                href={`/${p.kind === "trader" ? "traders" : "shops"}/${p.id}/bill${q}`}
                className="bk-row link"
              >
                <div className="bk-row-main">
                  <strong>{p.name}</strong>
                  <small>
                    {p.kind === "trader" ? `Trader · ${p.shops} shops` : "Shop"}
                    {Number(p.week) > 0
                      ? ` · chicken ${last ? "last" : "this"} week ${inr(p.week)}`
                      : ` · no deliveries ${last ? "last" : "this"} week`}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className={"bk-amount" + (Number(p.due) > 0 ? " due" : "")}>
                    {Number(p.due) > 0 ? `Owes ${inr(p.due)}` : "Nothing due"}
                  </span>
                  <span className="bk-pay">
                    {Number(p.week) > 0 ? "Send bill ›" : Number(p.due) > 0 ? "Send balance ›" : "View ›"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-empty-box">
          No weekly parties yet. Open a shop or trader and tick &quot;Pays
          weekly&quot;.
        </p>
      )}
    </div>
  );
}
