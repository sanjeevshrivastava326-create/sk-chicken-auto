import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { listTraders, shopDue, traderAccountId, traderReceipt } from "@/lib/book/queries";
import { EditingNote } from "@/components/book/edit-link";
import { db } from "@/lib/db";
import { TraderReceiptForm } from "@/components/book/trader-forms";
export const metadata = { title: "New trader receipt" };
export const dynamic = "force-dynamic";

export default async function NewTraderReceipt({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  await requireUser("bookAdmin");
  const id = (await params).id;
  const [trader] = await listTraders({ id });
  if (!trader) notFound();
  const account = await traderAccountId(id);
  const editBatch = (await searchParams).edit;
  const old =
    editBatch && /^T\d{5,}$/.test(editBatch) ? await traderReceipt(editBatch) : null;
  const edit = old && !old.deleted && old.traderId === id ? old : null;
  // Cash and UPI received with it (one payment).
  const paidBy = (label: string) =>
    (edit?.payments ?? [])
      .filter((p) => p.label === label)
      .reduce((a, p) => a + Number(p.amount), 0)
      .toFixed(2);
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
          <h1>
            {edit ? `Edit bill no. ${edit.batch}` : "Trader receipt"} · {trader.name}
          </h1>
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
      {edit && (
        <EditingNote
          what="trader receipt"
          back={`/traders/${id}/receipts/${edit.batch}`}
        />
      )}
      {trader.active || edit ? (
        <TraderReceiptForm
          key={edit?.batch ?? "new"}
          edit={
            edit
              ? {
                  batch: edit.batch,
                  date: edit.date,
                  lines: edit.lines,
                  cash: paidBy("CASH"),
                  upi: paidBy("UPI"),
                  upiRef: "",
                  note: "",
                }
              : undefined
          }
          traderId={id}
          traderName={trader.name}
          due={edit ? Number(edit.previous) : due}
          lastRate={last ? Number(last.rate).toFixed(2) : null}
        />
      ) : (
        <p className="bk-empty-box">This trader is inactive.</p>
      )}
    </div>
  );
}
