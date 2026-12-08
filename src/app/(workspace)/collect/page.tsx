import { requireUser } from "@/lib/session";
import {
  entryPeople,
  getSettings,
  isAdmin,
  listShops,
  upiPayee,
} from "@/lib/book/queries";
import { CollectForm } from "@/components/book/forms";
import { EditingNote } from "@/components/book/edit-link";
import { db } from "@/lib/db";
export const metadata = { title: "Collect due" };
export const dynamic = "force-dynamic";

export default async function Collect({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; edit?: string }>;
}) {
  const user = await requireUser("book");
  const editId = (await searchParams).edit;
  const old =
    editId && isAdmin(user.role)
      ? await db.duePayment.findUnique({ where: { id: editId } })
      : null;
  const edit = old && !old.cancelledAt && !old.batch ? old : null;
  const people = isAdmin(user.role) ? await entryPeople(user) : undefined;
  const shops = (await listShops()).sort(
    (a, b) => Number(b.due) - Number(a.due),
  );
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>{edit ? `Edit payment ${edit.number}` : "Collect due"}</h1>
      </header>
      {edit && (
        <EditingNote what="payment" back={`/shops/${edit.customerId}`} />
      )}
      <CollectForm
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
          edit
            ? {
                id: edit.id,
                number: edit.number,
                customerId: edit.customerId,
                collectorId: edit.collectorId,
                date: edit.date,
                cash: String(edit.cash),
                upi: String(edit.upi),
                upiRef: edit.upiRef,
                note: edit.note,
              }
            : undefined
        }
        initialShopId={(await searchParams).shop}
        people={people}
        payee={upiPayee(await getSettings())}
      />
    </div>
  );
}
