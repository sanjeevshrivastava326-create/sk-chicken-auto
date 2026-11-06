import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { ExpenseWorkspace } from "@/components/expenses/workspace";
import { titleFor } from "@/lib/titles";
export async function generateMetadata({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  return { title: titleFor((await params).section, "Expenses") };
}
export default async function Page({
  params,
}: {
  params: Promise<{ section: string }>;
}) {
  const u = await requireUser(),
    { section } = await params;
  if (
    ![
      "create",
      "history",
      "approvals",
      "driver",
      "reimbursements",
      "supplier-payments",
      "categories",
    ].includes(section)
  )
    notFound();
  if (
    section === "supplier-payments" &&
    !["OWNER", "ACCOUNTANT"].includes(u.role)
  )
    redirect("/forbidden");
  if (section === "categories" && u.role !== "OWNER") redirect("/forbidden");
  return (
    <ExpenseWorkspace
      key={section}
      section={section}
      role={u.role}
      userId={u.id}
    />
  );
}
