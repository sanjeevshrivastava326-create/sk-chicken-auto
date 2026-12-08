import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { listTraders, shopDue, traderAccountId } from "@/lib/book/queries";
import { db } from "@/lib/db";
import { TraderReceiptForm } from "@/components/book/trader-forms";
export const metadata = { title: "New trader receipt" };
export const dynamic = "force-dynamic";

export default async function NewTraderReceipt({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [trader] = await listTraders({ id });
  if (!trader) notFound();
  const account = await traderAccountId(id);
  const due = account ? Number(await shopDue(account)) : 0;
  const last = account
    ? await db.deliveryReceipt.findFirst({
        where: { customerId: account, cancelledAt: null },
        orderBy: { createdAt: "desc" },
        select: { rate: true },
      })
    : null;
  return (
    <div className="bk-page">
      <header className="bk-title-row">
        <div>
          <h1>Trader receipt · {trader.name}</h1>
          <p className="muted">
            One receipt for everything he took today: a line for each shop he
            sells to.
          </p>
        </div>
        <div className="action-row">
          <Link className="button" href={`/traders/${id}`}>
            Back
          </Link>
        </div>
      </header>
      {trader.active ? (
        <TraderReceiptForm
          traderId={id}
          traderName={trader.name}
          due={due}
          lastRate={last ? Number(last.rate).toFixed(2) : null}
        />
      ) : (
        <p className="bk-empty-box">This trader is inactive.</p>
      )}
    </div>
  );
}
