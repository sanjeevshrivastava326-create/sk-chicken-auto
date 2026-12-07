import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { requireUser } from "@/lib/session";
import { isAdmin, listShops, listTraders } from "@/lib/book/queries";
import { count, inr, when } from "@/lib/format";
import { NewShop } from "@/components/book/new-shop";
export const metadata = { title: "Shops" };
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
  }>;
}) {
  const user = await requireUser("book");
  const admin = isAdmin(user.role);
  const sp = await searchParams;
  const all = await listShops({ q: sp.q });
  // Deleted shops are hidden; their dues still count in the total.
  const deleted = all.filter((s) => !s.active).length;
  let shops = sp.deleted
    ? all.filter((s) => !s.active)
    : all.filter((s) => s.active);
  if (sp.sort === "due")
    shops = [...shops].sort((a, b) => Number(b.due) - Number(a.due));
  const owed = all.reduce((s, x) => s + Math.max(Number(x.due), 0), 0);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <h1>Shops</h1>
        <Link href="/shops?new=1" className="button primary" scroll={false}>
          <Plus size={17} aria-hidden="true" /> Add shop
        </Link>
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
            Search shops
          </label>
          <input
            id="shop-q"
            name="q"
            defaultValue={sp.q}
            placeholder="Search name or mobile"
          />
          {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
        </form>
        <nav className="segmented" aria-label="Sort">
          <Link
            href={`/shops${sp.q ? "?q=" + encodeURIComponent(sp.q) : ""}`}
            aria-current={sp.sort !== "due" ? "true" : undefined}
          >
            A–Z
          </Link>
          <Link
            href={`/shops?sort=due${sp.q ? "&q=" + encodeURIComponent(sp.q) : ""}`}
            aria-current={sp.sort === "due" ? "true" : undefined}
          >
            Most due
          </Link>
        </nav>
      </div>
      <p className="bk-totals-line">
        <span>
          {sp.deleted
            ? count(shops.length, "deleted shop")
            : count(shops.length, "shop")}
        </span>
        <span className={owed > 0 ? "warn" : ""}>Total due {inr(owed)}</span>
      </p>
      {shops.length ? (
        <ul className="bk-rows">
          {shops.map((s) => (
            <li key={s.id}>
              <Link href={`/shops/${s.id}`} className="bk-row link">
                <div className="bk-row-main">
                  <strong>{s.name}</strong>
                  <small>
                    {s.mobile}
                    {s.trader && ` · trader ${s.trader}`}
                    {s.weeklyBill && " · weekly"}
                    {s.lastDelivery &&
                      ` · last delivery ${when(s.lastDelivery)}`}
                    {!s.active && " · deleted"}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span className="bk-pay">
                    {s.rate ? `₹${s.rate}/kg` : "No rate"}
                  </span>
                  <span
                    className={"bk-amount" + (Number(s.due) > 0 ? " due" : "")}
                  >
                    {Number(s.due) > 0 ? `Due ${inr(s.due)}` : "No due"}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="bk-empty-box">No shops found.</p>
      )}
      {(deleted > 0 || sp.deleted) && (
        <p className="muted">
          <Link href={sp.deleted ? "/shops" : "/shops?deleted=1"}>
            {sp.deleted
              ? "Back to shops"
              : `Show ${count(deleted, "deleted shop")}`}
          </Link>
        </p>
      )}
    </div>
  );
}
