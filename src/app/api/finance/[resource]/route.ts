import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { currentUser } from "@/lib/session";
import { executeFinance } from "@/lib/finance/service";
import { readFinance } from "@/lib/finance/queries";
import { TradingError } from "@/lib/trading/validation";
function failure(error: unknown) {
  if (error instanceof z.ZodError)
    return Response.json(
      {
        error: error.issues
          .map((i) => i.path.join(".") + ": " + i.message)
          .join("; "),
      },
      { status: 422 },
    );
  if (error instanceof TradingError)
    return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (["P2002", "P2003", "P2025", "P2010", "P2004"].includes(error.code))
      return Response.json(
        {
          error:
            "Posting rejected by accounting controls or a duplicate/invalid reference. No changes saved; check source recognition, credits and references.",
        },
        { status: 409 },
      );
  }
  console.error(
    "Finance request failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return Response.json(
    {
      error: "Unable to complete this request. Retry with the same request ID.",
    },
    { status: 500 },
  );
}
export async function GET(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    const user = await currentUser();
    if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
    const { resource } = await params;
    const q = new URL(request.url).searchParams;
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .parse(q.get("page") ?? 1);
    const data = await readFinance(user.id, resource, {
      q: q.get("q") ?? undefined,
      id: q.get("id") ?? undefined,
      from: q.get("from") ? z.iso.date().parse(q.get("from")) : undefined,
      to: q.get("to") ? z.iso.date().parse(q.get("to")) : undefined,
      page,
    });
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return failure(e);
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
    if (Number(request.headers.get("content-length") ?? 0) > 100000)
      return Response.json({ error: "Request too large" }, { status: 413 });
    const body = await request.text();
    if (body.length > 100000)
      return Response.json({ error: "Request too large" }, { status: 413 });
    let data: unknown;
    try {
      data = JSON.parse(body);
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }
    return Response.json(await executeFinance(user.id, data), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return failure(e);
  }
}
