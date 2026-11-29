import { requireUser } from "@/lib/session";
import { PageHeader } from "@/ui/kit";
import { AskAi } from "@/components/ai/ask";
import { chatMessages, listChats, type ChatMessage } from "@/lib/ai/chats";
export const metadata = { title: "Ask AI" };
export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string; new?: string }>;
}) {
  const user = await requireUser("ai");
  const sp = await searchParams;
  const chats = await listChats(user.id);
  // Open the chosen chat, else the latest one, unless a new chat was asked for.
  const openId = sp.new
    ? null
    : (chats.find((c) => c.id === sp.chat)?.id ?? chats[0]?.id ?? null);
  const messages: ChatMessage[] = openId
    ? await chatMessages(user.id, openId)
    : [];
  return (
    <>
      <PageHeader
        title="Ask AI"
        description="Your business figures, and answers to anything else. Type or speak."
      />
      <AskAi
        key={openId ?? "new"}
        chats={chats}
        conversationId={openId}
        initial={messages}
      />
    </>
  );
}
