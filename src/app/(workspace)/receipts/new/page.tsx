import { requireUser } from "@/lib/session";
import { listShops } from "@/lib/book/queries";
import { ReceiptForm } from "@/components/book/receipt-form";
export const metadata = { title: "New receipt" };
export const dynamic = "force-dynamic";

export default async function NewReceipt({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  await requireUser("book");
  const shops = await listShops({ activeOnly: true });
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
        initialShopId={(await searchParams).shop}
      />
    </div>
  );
}
