import {
  receiveWhatsAppWebhook,
  verifyWebhookChallenge,
} from "@/lib/integrations/whatsapp/service";
import { verifyToken } from "@/lib/integrations/whatsapp/config";
import { allow } from "@/lib/integrations/rate-limit";

// Meta subscription handshake: echo hub.challenge only for the configured verify token.
export function GET(request: Request) {
  const challenge = verifyWebhookChallenge(
    new URL(request.url).searchParams,
    verifyToken(),
  );
  return challenge && /^[A-Za-z0-9_-]{1,200}$/.test(challenge)
    ? new Response(challenge, {
        status: 200,
        headers: { "Content-Type": "text/plain" },
      })
    : Response.json({ error: "Verification failed" }, { status: 403 });
}
// Signed (X-Hub-Signature-256) delivery statuses and inbound messages; 200 only after commit.
export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "direct";
  if (!allow("wa-webhook:" + ip, 600))
    return Response.json({ error: "Rate limited" }, { status: 429 });
  if (Number(request.headers.get("content-length") ?? 0) > 1_000_000)
    return Response.json({ error: "Too large" }, { status: 413 });
  const raw = await request.text();
  if (raw.length > 1_000_000)
    return Response.json({ error: "Too large" }, { status: 413 });
  try {
    const r = await receiveWhatsAppWebhook(
      raw,
      request.headers.get("x-hub-signature-256") ?? "",
    );
    return Response.json(r.body, {
      status: r.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    console.error("WhatsApp webhook could not be stored; Meta will retry");
    return Response.json({ error: "Temporarily unavailable" }, { status: 503 });
  }
}
