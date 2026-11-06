import { processDueGatewayEvents } from "@/lib/integrations/payments/service";
import { processNotifications } from "@/lib/integrations/whatsapp/service";
import { bearerMatches, integrationFailure } from "@/lib/integrations/http";

// Scheduler endpoint (cron or uptime job) that retries due integration work.
// Requires INTEGRATION_WORKER_TOKEN (>= 32 chars); never exposed to browsers.
export async function POST(request: Request) {
  if (
    !bearerMatches(
      request.headers.get("authorization"),
      process.env.INTEGRATION_WORKER_TOKEN,
    )
  )
    return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const gateway = await processDueGatewayEvents(25);
    // Notifications run after payment events so a posted capture can be confirmed.
    const whatsapp = await processNotifications(25);
    return Response.json(
      {
        gateway: gateway.map((g) => ({ id: g.id, outcome: g.outcome })),
        whatsapp: whatsapp.map((w) => ({ id: w.id, outcome: w.outcome })),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return integrationFailure(e);
  }
}
