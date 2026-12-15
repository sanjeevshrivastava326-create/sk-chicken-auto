import Link from "next/link";
import { requireUser } from "@/lib/session";
import { businessDate } from "@/lib/trading/math";
import { weekOf, weeklyParties } from "@/lib/book/queries";
import { count, inr } from "@/lib/format";
export const metadata = { title: "Weekly statements" };
export const dynamic = "force-dynamic";

const short = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(iso + "T00:00:00Z"));

// Every weekend: one statement per party (chicken taken, money paid, balance),
// sent from its page as a PDF on WhatsApp.
export default async function WeeklyStatements({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; show?: string }>;
}) {
  await requireUser("bookAdmin");
  const sp = await searchParams;
  const last = sp.week !== "this";
  const weeklyOnly = sp.show === "weekly";
  const { from, to } = weekOf(businessDate(), last ? -1 : 0);
  const parties = (await weeklyParties(from, to, undefined, { all: !weeklyOnly }))
    // Weekly payers first, then whoever owes the most.
    .sort(
      (a, b) =>
        Number(b.weekly) - Number(a.weekly) || Number(b.due) - Number(a.due),
    );
  const href = (p: { week?: string; show?: string }) => {
    const u = new URLSearchParams(
      Object.entries({
        week: last ? undefined : "this",
        show: weeklyOnly ? "weekly" : undefined,
        ...p,
      }).filter((e): e is [string, string] => !!e[1]),
    ).toString();
    return "/bills" + (u ? "?" + u : "");
  };
  const q = last ? "?week=last" : "";
  const took = parties.reduce((s, p) => s + Number(p.week), 0);
  const paid = parties.reduce((s, p) => s + Number(p.paid), 0);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Weekly statements</h1>
          <p className="muted">
            For each party: chicken taken this week, money paid, and what they
            still owe. Open a party and tap <strong>Send</strong> to share the
            statement on WhatsApp.
          </p>
        </div>
      </header>
      <div className="bk-filters">
        <nav className="segmented" aria-label="Week">
          <Link href={href({ week: undefined })} aria-current={last ? "true" : undefined}>
            Last week
          </Link>
          <Link href={href({ week: "this" })} aria-current={!last ? "true" : undefined}>
            This week
          </Link>
        </nav>
        <nav className="segmented" aria-label="Parties">
          <Link href={href({ show: undefined })} aria-current={!weeklyOnly ? "true" : undefined}>
            All parties
          </Link>
          <Link href={href({ show: "weekly" })} aria-current={weeklyOnly ? "true" : undefined}>
            Weekly payers
          </Link>
        </nav>
      </div>
      <p className="bk-totals-line">
        <span>
          {short(from)} – {short(to)} · {count(parties.length, "party", "parties")}
        </span>
        <span>Taken {inr(took)}</span>
        <span>Paid {inr(paid)}</span>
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
                    {p.kind === "trader" ? "Trader" : "Shop"}
                    {p.weekly && " · pays weekly"}
                    {" · "}took {inr(p.week)} · paid {inr(p.paid)}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className={"bk-amount" + (Number(p.due) > 0 ? " due" : "")}>
                    {Number(p.due) > 0 ? `Owes ${inr(p.due)}` : "Nothing due"}
                  </span>
                  <span className="bk-pay">Send statement ›</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-empty-box">
          {weeklyOnly
            ? "No weekly payers yet. Open a shop or trader and tick “Pays weekly”."
            : "Nobody took chicken, paid or owes anything in this week."}
        </p>
      )}
    </div>
  );
}
