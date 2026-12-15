import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { listShops, listTraders, traderAccountId } from "@/lib/book/queries";
import { billRange, PartyBillView } from "@/components/book/party-bill";
export const metadata = { title: "Trader bill" };
export const dynamic = "force-dynamic";

export default async function TraderBill({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string; week?: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [trader] = await listTraders({ id });
  if (!trader) notFound();
  const [shops, account] = await Promise.all([
    listShops({ traderId: id }),
    traderAccountId(id),
  ]);
  const { from, to } = billRange(await searchParams);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Statement for {trader.name}</h1>
          <p className="muted">
            All his receipts (his shops and trader receipts) in one bill.
          </p>
        </div>
        <div className="action-row">
          <Link className="button" href={`/traders/${id}`}>
            Back to trader
          </Link>
        </div>
      </header>
      <PartyBillView
        base={`/traders/${id}/bill`}
        party={trader.name}
        phone={trader.whatsapp || trader.mobile}
        customerIds={[...shops.map((s) => s.id), ...(account ? [account] : [])]}
        from={from}
        to={to}
        showShop
      />
    </div>
  );
}
