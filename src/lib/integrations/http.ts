import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { TradingError } from "@/lib/trading/validation";
import { ProviderError } from "./payments/provider";

// Shared error mapping for integration routes. Messages never include credentials.
export function integrationFailure(error: unknown) {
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
  if (error instanceof ProviderError)
    return Response.json(
      { error: "Provider: " + error.message },
      { status: error.status },
    );
  if (
    error instanceof Error &&
    /^(GATEWAY|MESSAGING)_UNAVAILABLE:/.test(error.message)
  )
    return Response.json(
      {
        error: error.message.replace(
          /^(GATEWAY|MESSAGING)_UNAVAILABLE: /,
          "Integration unavailable: ",
        ),
      },
      { status: 503 },
    );
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    ["P2002", "P2003", "P2025", "P2010", "P2004"].includes(error.code)
  )
    return Response.json(
      {
        error:
          "Rejected by accounting controls or a duplicate reference. No changes saved.",
      },
      { status: 409 },
    );
  console.error(
    "Integration request failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return Response.json(
    {
      error: "Unable to complete this request. Retry with the same request ID.",
    },
    { status: 500 },
  );
}
export async function readJsonCommand(request: Request) {
  if (
    request.headers.get("origin") !==
    new URL(process.env.BETTER_AUTH_URL ?? request.url).origin
  )
    return {
      error: Response.json(
        { error: "Invalid request origin" },
        { status: 403 },
      ),
    };
  if (!request.headers.get("content-type")?.includes("application/json"))
    return {
      error: Response.json({ error: "JSON content required" }, { status: 415 }),
    };
  const body = await request.text();
  if (body.length > 100000)
    return {
      error: Response.json({ error: "Request too large" }, { status: 413 }),
    };
  try {
    return { data: JSON.parse(body) as unknown };
  } catch {
    return { error: Response.json({ error: "Invalid JSON" }, { status: 400 }) };
  }
}
export function bearerMatches(
  header: string | null,
  expected: string | undefined,
) {
  if (!expected || expected.length < 32 || !header?.startsWith("Bearer "))
    return false;
  const a = Buffer.from(header.slice(7)),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
