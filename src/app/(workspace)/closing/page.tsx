import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { ClosingWorkspace } from "@/components/closing/workspace";
export const metadata = { title: "Daily closing" };
export default async function Page() {
  const u = await requireUser();
  if (!["OWNER", "ACCOUNTANT"].includes(u.role)) redirect("/forbidden");
  return <ClosingWorkspace role={u.role} userId={u.id} />;
}
