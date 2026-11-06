import { after } from "next/server";
import {
  receiveWebhook,
  processGatewayEvent,
} from "@/lib/integrations/payments/service";
import { allow } from "@/lib/integrations/rate-limit";
import { processNotifications } from "@/lib/integrations/whatsapp/service";

// Public provider endpoint: authenticity comes only from the HMAC signature over
// the raw body. 2xx is returned only after the event row is durably stored.
export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "direct";
  if (!allow("webhook:" + ip, 600))
    return Response.json({ error: "Rate limited" }, { status: 429 });
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000)
    return Response.json({ error: "Too large" }, { status: 413 });
  const raw = await request.text();
  if (raw.length > 1_000_000)
    return Response.json({ error: "Too large" }, { status: 413 });
  try {
    const r = await receiveWebhook(raw, request.headers);
    if (r.eventRowId) {
      const id = r.eventRowId;
      after(async () => {
        await processGatewayEvent(id).catch(() =>
          console.error("Gateway event processing deferred to retry worker"),
        );
        // Payment posting is complete before any message is attempted.
        await processNotifications(10).catch(() => undefined);
      });
    }
    return Response.json(r.body, {
      status: r.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    console.error("Gateway webhook could not be stored; provider will retry");
    return Response.json({ error: "Temporarily unavailable" }, { status: 503 });
  }
}
export function GET() {
  return Response.json({ error: "Method not allowed" }, { status: 405 });
}
