import { requireUser } from "@/lib/session";
import {
  entryPeople,
  getSettings,
  isAdmin,
  listShops,
  upiPayee,
} from "@/lib/book/queries";
import { ReceiptForm } from "@/components/book/receipt-form";
import { EditingNote } from "@/components/book/edit-link";
import { listReceipts } from "@/lib/book/queries";
import { redirect } from "next/navigation";
export const metadata = { title: "New receipt" };
export const dynamic = "force-dynamic";

export default async function NewReceipt({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; driver?: string; edit?: string }>;
}) {
  const user = await requireUser("book");
  const sp = await searchParams;
  // Owner editing a saved receipt.
  const [old] =
    sp.edit && isAdmin(user.role)
      ? await listReceipts(user, { id: sp.edit, limit: 1 })
      : [];
  const edit = old && !old.cancelledAt ? old : undefined;
  if (edit?.batch && edit.traderId)
    redirect(`/traders/${edit.traderId}/receipts/new?edit=${edit.batch}`);
  const [shops, people, settings] = await Promise.all([
    listShops({ activeOnly: true }),
    isAdmin(user.role) ? entryPeople(user) : Promise.resolve(undefined),
    getSettings(),
  ]);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>{edit ? `Edit receipt ${edit.number}` : "New receipt"}</h1>
      </header>
      {edit && <EditingNote what="receipt" back={`/receipts/${edit.id}`} />}
      <ReceiptForm
        shops={shops.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          rate: s.rate,
          due: s.due,
          mobile: s.mobile,
        }))}
        key={edit?.id ?? "new"}
        edit={
          edit && {
            id: edit.id,
            number: edit.number,
            customerId: edit.customerId,
            driverId: edit.driverId,
            date: edit.date,
            kg: String(Number(edit.kg)),
            rate: edit.rate,
            birds: edit.birds,
            cash: edit.cash,
            upi: edit.upi,
            upiRef: edit.upiRef,
            vehicle: edit.vehicle,
            note: edit.note,
            due: edit.due,
          }
        }
        initialShopId={edit?.customerId ?? sp.shop}
        people={people}
        payee={upiPayee(settings)}
        initialDriverId={
          edit?.driverId ??
          (people?.some((p) => p.id === sp.driver) ? sp.driver : undefined)
        }
      />
    </div>
  );
}
