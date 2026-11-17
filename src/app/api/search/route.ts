import { currentUser } from "@/lib/session";
import { globalSearch } from "@/lib/search/service";
import { TradingError } from "@/lib/trading/validation";

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    return Response.json(await globalSearch(user.id, q), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    if (e instanceof TradingError)
      return Response.json({ error: e.message }, { status: e.status });
    console.error("Search failed");
    return Response.json({ error: "Search unavailable" }, { status: 500 });
  }
}
