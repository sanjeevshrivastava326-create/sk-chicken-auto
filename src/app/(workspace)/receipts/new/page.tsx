import { requireUser } from "@/lib/session";
import { entryPeople, isAdmin, listShops } from "@/lib/book/queries";
import { ReceiptForm } from "@/components/book/receipt-form";
export const metadata = { title: "New receipt" };
export const dynamic = "force-dynamic";

export default async function NewReceipt({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string; driver?: string }>;
}) {
  const user = await requireUser("book");
  const sp = await searchParams;
  const [shops, people] = await Promise.all([
    listShops({ activeOnly: true }),
    isAdmin(user.role) ? entryPeople(user) : Promise.resolve(undefined),
  ]);
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>New receipt</h1>
      </header>
      <ReceiptForm
        shops={shops.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          rate: s.rate,
          due: s.due,
          mobile: s.mobile,
        }))}
        initialShopId={sp.shop}
        people={people}
        initialDriverId={
          people?.some((p) => p.id === sp.driver) ? sp.driver : undefined
        }
      />
    </div>
  );
}
