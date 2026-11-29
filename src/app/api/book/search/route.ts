import { currentUser } from "@/lib/session";
import { can } from "@/lib/permissions";
import { bookSearch } from "@/lib/book/search";

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !can(user.role, "book"))
    return Response.json({ error: "Unauthorised" }, { status: 401 });
  const q = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return Response.json(await bookSearch(user, q), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    console.error("Book search failed");
    return Response.json({ error: "Search unavailable" }, { status: 500 });
  }
}
