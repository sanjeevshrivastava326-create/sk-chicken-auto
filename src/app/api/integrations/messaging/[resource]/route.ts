import { currentUser } from "@/lib/session";
import { readMessaging } from "@/lib/integrations/whatsapp/queries";
import { executeMessagingCommand } from "@/lib/integrations/whatsapp/service";
import { integrationFailure, readJsonCommand } from "@/lib/integrations/http";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const q = new URL(request.url).searchParams;
    const data = await readMessaging(user.id, (await params).resource, {
      q: q.get("q") ?? undefined,
      status: q.get("status") ?? undefined,
      customerId: q.get("customerId") ?? undefined,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return integrationFailure(e);
  }
}
export async function POST(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    if ((await params).resource !== "commands")
      return Response.json(
        { error: "Use the commands resource for mutations" },
        { status: 405 },
      );
    const body = await readJsonCommand(request);
    if (body.error) return body.error;
    return Response.json(await executeMessagingCommand(user.id, body.data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return integrationFailure(e);
  }
}
