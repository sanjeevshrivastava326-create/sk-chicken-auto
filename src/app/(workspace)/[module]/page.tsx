import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/ui/kit";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { mayRead } from "@/lib/trading/service";
import { TradingWorkspace } from "@/components/trading/workspace";
import { titleFor } from "@/lib/titles";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ module: string }>;
}) {
  return { title: titleFor((await params).module) };
}
export default async function Module({
  params,
  searchParams,
}: {
  params: Promise<{ module: string }>;
  searchParams: Promise<{ id?: string }>;
}) {
  const { module } = await params;
  const user = await requireUser();
  if (module === "sales") redirect("/orders");
  if (module === "accounts") {
    await requireUser("accounts");
    return (
      <>
        <PageHeader
          eyebrow="Finance"
          title="Accounts workspace"
          description="Shortcuts to invoices, orders, purchases, deliveries and stock."
        />
        <section className="panel">
          <h2>Trading and financial records</h2>
          <p>
            Create delivery-backed invoices and inspect posted ledgers.
            Payments, cash custody and deposits are in Payments & cash.
          </p>
          <div className="action-row">
            <Link href="/finance/invoices">Invoices and financial ledgers</Link>
            <Link href="/orders">Orders</Link>
            <Link href="/purchases">Purchases & receipts</Link>
            <Link href="/delivery-history">Delivery history</Link>
            <Link href="/stock">Stock reconciliation</Link>
          </div>
        </section>
      </>
    );
  }
  const resource =
    module === "deliveries"
      ? "trips"
      : module === "delivery-history"
        ? "deliveries"
        : module;
  if (
    ![
      "exceptions",
      "customers",
      "suppliers",
      "products",
      "rates",
      "orders",
      "purchases",
      "stock",
      "movements",
      "trips",
      "deliveries",
    ].includes(resource)
  )
    notFound();
  if (!mayRead(user.role, resource)) redirect("/forbidden");
  return (
    <TradingWorkspace
      key={resource}
      resource={resource}
      role={user.role}
      userId={user.id}
      initialId={(await searchParams).id}
    />
  );
}
