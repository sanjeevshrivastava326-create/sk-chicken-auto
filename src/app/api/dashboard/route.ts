import { currentUser } from "@/lib/session";
import { readTrading } from "@/lib/trading/queries";
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
  return Response.json(await readTrading(user.id, "dashboard"), {
    headers: { "Cache-Control": "no-store" },
  });
}
