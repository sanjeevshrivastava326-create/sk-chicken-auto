import { requireUser } from "@/lib/session";
import {
  entryPeople,
  getSettings,
  isAdmin,
  listShops,
  upiPayee,
} from "@/lib/book/queries";
import { CollectForm } from "@/components/book/forms";
export const metadata = { title: "Collect due" };
export const dynamic = "force-dynamic";

export default async function Collect({
  searchParams,
}: {
  searchParams: Promise<{ shop?: string }>;
}) {
  const user = await requireUser("book");
  const people = isAdmin(user.role) ? await entryPeople(user) : undefined;
  const shops = (await listShops()).sort(
    (a, b) => Number(b.due) - Number(a.due),
  );
  return (
    <div className="bk-page narrow">
      <header className="bk-title-row">
        <h1>Collect due</h1>
      </header>
      <CollectForm
        shops={shops.map((s) => ({
          id: s.id,
          code: s.code,
          name: s.name,
          rate: s.rate,
          due: s.due,
          mobile: s.mobile,
        }))}
        initialShopId={(await searchParams).shop}
        people={people}
        payee={upiPayee(await getSettings())}
      />
    </div>
  );
}
