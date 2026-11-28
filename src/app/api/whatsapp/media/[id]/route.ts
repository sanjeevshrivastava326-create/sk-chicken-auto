import { currentUser } from "@/lib/session";
import { inboxMedia } from "@/lib/integrations/whatsapp/inbox";
import { TradingError } from "@/lib/trading/validation";
export const runtime = "nodejs";

// A photo / voice note a shop sent, fetched from Meta for the owner only.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorised", { status: 401 });
  try {
    const f = await inboxMedia(user.id, (await params).id);
    return new Response(f.bytes, {
      headers: {
        "Content-Type": f.mimeType,
        "Content-Disposition": f.inline ? "inline" : "attachment",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof TradingError)
      return new Response(e.message, { status: e.status });
    return new Response("Media not available", { status: 502 });
  }
}
