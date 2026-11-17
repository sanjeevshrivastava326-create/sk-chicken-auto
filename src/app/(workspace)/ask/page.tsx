import { requireUser } from "@/lib/session";
import { PageHeader } from "@/ui/kit";
import { AskAi } from "@/components/ai/ask";
export const metadata = { title: "Ask AI" };
export default async function Page() {
  await requireUser("ai");
  return (
    <>
      <PageHeader
        eyebrow="Owner"
        title="Ask AI"
        description="Plain-language answers from your own reports, with the report and dates shown."
      />
      <AskAi />
    </>
  );
}
