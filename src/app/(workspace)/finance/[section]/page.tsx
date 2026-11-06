import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { FinanceWorkspace } from "@/components/finance/workspace";
import { titleFor } from "@/lib/titles";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  return { title: titleFor((await params).section, "Finance") };
}
export default async function FinancePage({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ id?: string }>;
}) {
  const user = await requireUser(),
    { section } = await params;
  const allowed = [
    "invoices",
    "customer-ledger",
    "supplier-ledger",
    "inventory-recognition",
    "journals",
    "trial-balance",
    "ageing",
    "billing-settings",
  ];
  if (!allowed.includes(section)) notFound();
  if (
    user.role === "DRIVER" ||
    (user.role === "SALES" &&
      !["invoices", "customer-ledger", "ageing"].includes(section))
  )
    redirect("/forbidden");
  return (
    <FinanceWorkspace
      key={section}
      section={section}
      role={user.role}
      initialId={(await searchParams).id}
    />
  );
}
