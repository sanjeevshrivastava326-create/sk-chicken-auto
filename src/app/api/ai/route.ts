import { z } from "zod";
import { currentUser } from "@/lib/session";
import { askInChat } from "@/lib/ai/chats";
import { AiError } from "@/lib/ai/provider";
import { TradingError } from "@/lib/trading/validation";
export const runtime = "nodejs";

// Ask a question in a saved chat (a new chat when no conversationId).
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const body = await request.json().catch(() => null);
    return Response.json(await askInChat(user.id, body), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof TradingError || e instanceof AiError)
      return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError)
      return Response.json(
        { error: "Ask a question of 2-500 characters" },
        { status: 422 },
      );
    console.error("Ask AI failed");
    return Response.json({ error: "Ask AI unavailable" }, { status: 503 });
  }
}
