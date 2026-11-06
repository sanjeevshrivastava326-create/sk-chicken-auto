import { currentUser } from "@/lib/session";
import { db } from "@/lib/db";
export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Unauthorised" }, { status: 401 });
  if (user.role !== "OWNER")
    return Response.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") ?? "").slice(0, 100);
  const page = Math.max(
    1,
    Math.min(100000, Math.floor(Number(params.get("page")) || 1)),
  );
  const events = await db.auditLog.findMany({
    where: q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { entityId: { contains: q, mode: "insensitive" } },
            { requestId: { contains: q, mode: "insensitive" } },
          ],
        }
      : {},
    take: 50,
    skip: (page - 1) * 50,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      requestId: true,
      createdAt: true,
      actor: { select: { name: true } },
    },
  });
  return Response.json(events, { headers: { "Cache-Control": "no-store" } });
}
