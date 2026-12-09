import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requireUser } from "@/lib/session";
import { isAdmin, listShops, listTraders } from "@/lib/book/queries";
import { count, inr, when } from "@/lib/format";
import { NewShop } from "@/components/book/new-shop";
export const metadata = { title: "Parties" };
export const dynamic = "force-dynamic";

export default async function Shops({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    sort?: string;
    new?: string;
    trader?: string;
    deleted?: string;
    kind?: string;
  }>;
}) {
  const user = await requireUser("book");
  const admin = isAdmin(user.role);
  const sp = await searchParams;
  const [all, allTraders] = await Promise.all([
    listShops({ q: sp.q }),
    admin ? listTraders() : Promise.resolve([]),
  ]);
  // Parties: shops and traders in one list (owner sees traders).
  const q = sp.q?.trim().toLowerCase();
  const traders = allTraders.filter(
    (t) => !q || t.name.toLowerCase().includes(q) || t.mobile.includes(q),
  );
  // A trader's own due = his total minus the shops listed under him.
  const underTrader = (await listShops()).reduce(
    (m, s) => (s.traderId ? m.set(s.traderId, (m.get(s.traderId) ?? 0) + Number(s.due)) : m),
    new Map<string, number>(),
  );
  const kind = sp.kind === "shops" || sp.kind === "traders" ? sp.kind : "all";
  // Deleted shops and inactive traders are hidden; their dues still count.
  const deleted =
    all.filter((s) => !s.active).length + traders.filter((t) => !t.active).length;
  type Row =
    | { kind: "shop"; id: string; name: string; due: number; s: (typeof all)[number] }
    | { kind: "trader"; id: string; name: string; due: number; t: (typeof traders)[number] };
  let rows: Row[] = [
    ...(kind !== "traders"
      ? all
          .filter((s) => (sp.deleted ? !s.active : s.active))
          .map((s) => ({ kind: "shop" as const, id: s.id, name: s.name, due: Number(s.due), s }))
      : []),
    ...(kind !== "shops"
      ? traders
          .filter((t) => (sp.deleted ? !t.active : t.active))
          .map((t) => ({ kind: "trader" as const, id: t.id, name: t.name, due: Number(t.due), t }))
      : []),
  ];
  rows =
    sp.sort === "due"
      ? rows.sort((a, b) => b.due - a.due)
      : rows.sort((a, b) => a.name.localeCompare(b.name));
  const owed =
    all.reduce((s, x) => s + Math.max(Number(x.due), 0), 0) +
    allTraders.reduce(
      (s, t) => s + Math.max(Number(t.due) - (underTrader.get(t.id) ?? 0), 0),
      0,
    );
  const shopCount = rows.filter((r) => r.kind === "shop").length;
  const traderCount = rows.length - shopCount;
  const qs = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(
      Object.entries({ q: sp.q, sort: sp.sort, kind: kind === "all" ? undefined : kind, ...p })
        .filter((e): e is [string, string] => !!e[1]),
    ).toString();
    return "/shops" + (u ? "?" + u : "");
  };
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <h1>Parties</h1>
        <div className="action-row">
          <Link href="/shops?new=1" className="button primary" scroll={false}>
            <Plus size={17} aria-hidden="true" /> Add shop
          </Link>
          {admin && (
            <Link href="/traders?new=1" className="button">
              <Plus size={17} aria-hidden="true" /> Add trader
            </Link>
          )}
        </div>
      </header>
      {sp.new && (
        <NewShop
          admin={admin}
          traders={admin ? (await listTraders()).filter((t) => t.active) : []}
          traderId={sp.trader}
        />
      )}
      <div className="bk-filters">
        <form className="bk-search" action="/shops">
          <Search size={18} aria-hidden="true" />
          <label className="sr-only" htmlFor="shop-q">
            Search parties
          </label>
          <input
            id="shop-q"
            name="q"
            defaultValue={sp.q}
            placeholder="Search name or mobile"
          />
          {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
          {kind !== "all" && <input type="hidden" name="kind" value={kind} />}
        </form>
        {admin && (
          <nav className="segmented" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["shops", "Shops"],
                ["traders", "Traders"],
              ] as const
            ).map(([k, l]) => (
              <Link
                key={k}
                href={qs({ kind: k === "all" ? undefined : k })}
                aria-current={kind === k ? "true" : undefined}
              >
                {l}
              </Link>
            ))}
          </nav>
        )}
        <nav className="segmented" aria-label="Sort">
          <Link
            href={qs({ sort: undefined })}
            aria-current={sp.sort !== "due" ? "true" : undefined}
          >
            A–Z
          </Link>
          <Link
            href={qs({ sort: "due" })}
            aria-current={sp.sort === "due" ? "true" : undefined}
          >
            Most due
          </Link>
        </nav>
      </div>
      <p className="bk-totals-line">
        <span>
          {sp.deleted && "Deleted: "}
          {count(shopCount, "shop")}
          {admin && ` · ${count(traderCount, "trader")}`}
        </span>
        <span className={owed > 0 ? "warn" : ""}>Total due {inr(owed)}</span>
      </p>
      {rows.length ? (
        <ul className="bk-rows">
          {rows.map((r) =>
            r.kind === "trader" ? (
              <li key={"t" + r.id}>
                <Link href={`/traders/${r.id}`} className="bk-row link">
                  <div className="bk-row-main">
                    <strong>{r.name}</strong>
                    <small>
                      {r.t.mobile} · Trader
                      {r.t.shops > 0 && ` · ${count(r.t.shops, "shop")}`}
                      {r.t.weeklyBill && " · weekly"}
                      {!r.t.active && " · inactive"}
                    </small>
                  </div>
                  <div className="bk-row-side">
                    <span className="bk-pay">Trader</span>
                    <span className={"bk-amount" + (r.due > 0 ? " due" : "")}>
                      {r.due > 0 ? `Due ${inr(r.t.due)}` : "No due"}
                    </span>
                  </div>
                </Link>
              </li>
            ) : (
            <li key={r.id}>
              <Link href={`/shops/${r.s.id}`} className="bk-row link">
                <div className="bk-row-main">
                  <strong>{r.s.name}</strong>
                  <small>
                    {r.s.mobile}
                    {r.s.trader && ` · trader ${r.s.trader}`}
                    {r.s.weeklyBill && " · weekly"}
                    {r.s.lastDelivery &&
                      ` · last delivery ${when(r.s.lastDelivery)}`}
                    {!r.s.active && " · deleted"}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className="bk-pay">
                    {r.s.rate ? `₹${r.s.rate}/kg` : "No rate"}
                  </span>
                  <span
                    className={"bk-amount" + (Number(r.s.due) > 0 ? " due" : "")}
                  >
                    {Number(r.s.due) > 0 ? `Due ${inr(r.s.due)}` : "No due"}
                  </span>
                </div>
              </Link>
            </li>
            ),
          )}
        </ul>
      ) : (
        <p className="bk-empty-box">No parties found.</p>
      )}
      {(deleted > 0 || sp.deleted) && (
        <p className="muted">
          <Link href={sp.deleted ? "/shops" : "/shops?deleted=1"}>
            {sp.deleted
              ? "Back to parties"
              : `Show ${deleted} deleted`}
          </Link>
        </p>
      )}
    </div>
  );
}
