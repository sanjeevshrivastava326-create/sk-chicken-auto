import { currentUser } from "@/lib/session";
import { deleteChat } from "@/lib/ai/chats";
import { TradingError } from "@/lib/trading/validation";
export const runtime = "nodejs";

// Delete one of your own saved Ask AI chats.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
  if (
    request.headers.get("origin") !==
    new URL(process.env.BETTER_AUTH_URL ?? request.url).origin
  )
    return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    await deleteChat(user.id, (await params).id);
    return new Response(null, { status: 204 });
  } catch (e) {
    if (e instanceof TradingError)
      return Response.json({ error: e.message }, { status: e.status });
    return Response.json({ error: "Could not delete" }, { status: 500 });
  }
}
