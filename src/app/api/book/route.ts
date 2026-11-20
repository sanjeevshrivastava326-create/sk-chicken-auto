import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { currentUser } from "@/lib/session";
import { executeBook } from "@/lib/book/service";
import { TradingError } from "@/lib/trading/validation";

// Delivery book commands (receipts, dues, expenses, cash, shops, drivers).
export async function POST(request: Request) {
  try {
    const user = await currentUser();
    if (!user)
      return Response.json({ error: "Please sign in again" }, { status: 401 });
    if (
      request.headers.get("origin") !==
      new URL(process.env.BETTER_AUTH_URL ?? request.url).origin
    )
      return Response.json(
        { error: "Invalid request origin" },
        { status: 403 },
      );
    if (!request.headers.get("content-type")?.includes("application/json"))
      return Response.json({ error: "JSON content required" }, { status: 415 });
    const body = await request.text();
    // Room for one signature or one compressed bill photo.
    if (body.length > 900000)
      return Response.json(
        { error: "Photo too large; take it again" },
        { status: 413 },
      );
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }
    return Response.json(await executeBook(user.id, data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof z.ZodError)
      return Response.json(
        { error: error.issues.map((i) => i.message).join("; ") },
        { status: 422 },
      );
    if (error instanceof TradingError)
      return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof Prisma.PrismaClientKnownRequestError)
      return Response.json(
        { error: "Not saved: the details were rejected. Check and try again." },
        { status: 409 },
      );
    console.error(
      "Book request failed",
      error instanceof Error ? error.name : "UnknownError",
    );
    return Response.json(
      { error: "Could not save. Check the connection and try again." },
      { status: 500 },
    );
  }
}
