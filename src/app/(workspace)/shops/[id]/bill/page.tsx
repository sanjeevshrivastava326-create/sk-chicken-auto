import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { listShops } from "@/lib/book/queries";
import { billRange, PartyBillView } from "@/components/book/party-bill";
export const metadata = { title: "Weekly bill" };
export const dynamic = "force-dynamic";

export default async function ShopBill({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string; week?: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [shop] = await listShops({ id });
  if (!shop) notFound();
  const { from, to } = billRange(await searchParams);
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Statement for {shop.name}</h1>
          <p className="muted">
            All receipts of these dates in one bill.
          </p>
        </div>
        <div className="action-row">
          <Link className="button" href={`/shops/${id}`}>
            Back to shop
          </Link>
        </div>
      </header>
      <PartyBillView
        base={`/shops/${id}/bill`}
        party={shop.name}
        phone={shop.whatsapp || shop.mobile}
        customerIds={[id]}
        from={from}
        to={to}
        showShop={false}
      />
    </div>
  );
}
