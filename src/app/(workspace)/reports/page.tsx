import { requireUser } from "@/lib/session";
import { ReportWorkspace } from "@/components/reporting/workspace";
export const metadata = { title: "Reports" };
export default async function Page() {
  const user = await requireUser();
  return <ReportWorkspace role={user.role} />;
}
