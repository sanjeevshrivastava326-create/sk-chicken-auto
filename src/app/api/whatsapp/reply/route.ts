import { z } from "zod";
import { currentUser } from "@/lib/session";
import { sendReply } from "@/lib/integrations/whatsapp/inbox";
import { TradingError } from "@/lib/trading/validation";
export const runtime = "nodejs";

// The owner's typed WhatsApp reply to a shop (within 24 hours of its message).
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user)
    return Response.json({ error: "Please sign in again" }, { status: 401 });
  if (
    request.headers.get("origin") !==
    new URL(process.env.BETTER_AUTH_URL ?? request.url).origin
  )
    return Response.json({ error: "Invalid request origin" }, { status: 403 });
  try {
    const body = await request.json().catch(() => null);
    return Response.json(await sendReply(user.id, body));
  } catch (e) {
    if (e instanceof TradingError)
      return Response.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError)
      return Response.json(
        { error: "Type a message (up to 2000 characters)" },
        { status: 422 },
      );
    console.error("WhatsApp reply failed");
    return Response.json(
      { error: "Could not send; try again" },
      { status: 500 },
    );
  }
}
