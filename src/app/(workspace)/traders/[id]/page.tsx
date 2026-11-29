import Link from "next/link";
import { Haptic } from "@/ui/haptic";
import { notFound } from "next/navigation";
import { CircleCheck, CirclePlus, FileText, Phone } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getSettings, listShops, listTraders } from "@/lib/book/queries";
import { ShareWhatsApp } from "@/components/book/share-whatsapp";
import { reminderMessage, waNumber } from "@/lib/book/share";
import { count, inr, when } from "@/lib/format";
import {
  RemoveFromTrader,
  TraderCollectForm,
  TraderForm,
  TraderShopPicker,
} from "@/components/book/trader-forms";
export const metadata = { title: "Trader" };
export const dynamic = "force-dynamic";

export default async function TraderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [trader] = await listTraders({ id });
  if (!trader) notFound();
  const [all, settings] = await Promise.all([listShops(), getSettings()]);
  const mine = all.filter((s) => s.traderId === id);
  const others = all.filter((s) => s.traderId !== id && s.active);
  const paid = (await searchParams).paid;
  const due = Number(trader.due);
  const wa = waNumber(trader.whatsapp || trader.mobile);
  return (
    <div className="bk-page">
      {paid && (
        <div className="bk-saved" role="status">
          <Haptic />
          <CircleCheck aria-hidden="true" />
          <div>
            <strong>Payment saved</strong>
            <span>Shared across his shops as {paid.split(",").join(", ")}.</span>
          </div>
        </div>
      )}
      <header className="bk-title-row">
        <div>
          <h1>{trader.name}</h1>
          <p className="muted">
            Trader · {count(mine.length, "shop")}
            {trader.weeklyBill && " · weekly bill"}
            {!trader.active && " · inactive"}
          </p>
        </div>
        <div className="action-row">
          <a className="button" href={`tel:${trader.mobile}`}>
            <Phone size={16} aria-hidden="true" /> Call
          </a>
        </div>
      </header>

      <section className="bk-stats" aria-label="Trader summary">
        <div className={"bk-stat " + (due > 0 ? "warn" : "")}>
          <span className="bk-stat-label">Due now (all shops)</span>
          <span className="bk-stat-value">{inr(trader.due)}</span>
        </div>
        <div className="bk-stat">
          <span className="bk-stat-label">Shops</span>
          <span className="bk-stat-value">{mine.length}</span>
        </div>
      </section>

      <nav className="bk-actions two" aria-label="Trader actions">
        <Link href={`/traders/${id}/bill`} className="bk-action primary-action">
          <FileText aria-hidden="true" />
          <span>Make bill (one for all shops)</span>
        </Link>
        <Link href="#collect" className="bk-action">
          <CirclePlus aria-hidden="true" />
          <span>Receive payment</span>
        </Link>
      </nav>

      {due > 0 && (
        <section className="bk-share-card" aria-label="Remind trader">
          <p>
            <strong>
              Remind {trader.name} to pay {inr(trader.due)}
            </strong>
          </p>
          <ShareWhatsApp
            phone={wa}
            label="Send due reminder"
            text={reminderMessage(trader, trader.due, null, settings)}
          />
        </section>
      )}

      <section className="bk-section" aria-labelledby="t-shops">
        <h2 id="t-shops">His shops</h2>
        {mine.length ? (
          <ul className="bk-rows">
            {mine.map((s) => (
              <li key={s.id} className="bk-row">
                <div className="bk-row-main">
                  <strong>
                    <Link href={`/shops/${s.id}`}>{s.name}</Link>
                  </strong>
                  <small>
                    {s.rate ? `₹${s.rate}/kg` : "No rate"}
                    {s.lastDelivery && ` · last delivery ${when(s.lastDelivery)}`}
                  </small>
                </div>
                <div className="bk-row-side">
                  <span
                    className={"bk-amount" + (Number(s.due) > 0 ? " due" : "")}
                  >
                    {Number(s.due) > 0 ? `Due ${inr(s.due)}` : "No due"}
                  </span>
                  <Link
                    href={`/receipts/new?shop=${s.id}`}
                    className="bk-link-button"
                  >
                    New receipt
                  </Link>
                  <RemoveFromTrader shopId={s.id} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="bk-empty-box">No shops under this trader yet.</p>
        )}
      </section>

      <section className="bk-section bk-card" aria-labelledby="t-add">
        <h2 id="t-add">Add a shop to {trader.name}</h2>
        <TraderShopPicker
          traderId={id}
          shops={others.map((s) => ({ id: s.id, name: s.name, trader: s.trader }))}
        />
        <Link className="button" href={`/shops?new=1&trader=${id}`}>
          Add a new shop for him
        </Link>
      </section>

      <section className="bk-section bk-card" id="collect" aria-labelledby="t-pay">
        <h2 id="t-pay">Receive payment from {trader.name}</h2>
        {due > 0 ? (
          <TraderCollectForm traderId={id} due={due} />
        ) : (
          <p className="muted">Nothing due.</p>
        )}
      </section>

      <section className="bk-section bk-card" aria-labelledby="t-edit">
        <h2 id="t-edit">Trader details</h2>
        <TraderForm
          initial={{
            id,
            name: trader.name,
            mobile: trader.mobile,
            whatsapp: trader.whatsapp ?? "",
            weeklyBill: trader.weeklyBill,
            active: trader.active,
          }}
        />
      </section>
    </div>
  );
}
