import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { PaymentsWorkspace } from "@/components/payments/workspace";
import { titleFor } from "@/lib/titles";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  return { title: titleFor((await params).section, "Payments") };
}
export default async function PaymentsPage({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const user = await requireUser(),
    { section } = await params;
  const all = [
    "collect",
    "history",
    "allocations",
    "cash-count",
    "driver",
    "handover",
    "verification",
    "discrepancies",
    "advances",
    "digital",
    "custody",
    "deposits",
    "reconciliation",
    "settings",
  ];
  if (!all.includes(section)) notFound();
  if (
    !["OWNER", "ACCOUNTANT"].includes(user.role) &&
    [
      "verification",
      "discrepancies",
      "digital",
      "deposits",
      "reconciliation",
      "settings",
    ].includes(section)
  )
    redirect("/forbidden");
  return (
    <PaymentsWorkspace
      key={section}
      section={section}
      role={user.role}
      userId={user.id}
    />
  );
}
