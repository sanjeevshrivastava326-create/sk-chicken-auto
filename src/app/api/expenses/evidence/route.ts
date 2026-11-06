import { currentUser } from "@/lib/session";
import { db } from "@/lib/db";
export async function GET(req: Request) {
  const u = await currentUser();
  if (!u) return new Response(null, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id || id.length > 80) return new Response(null, { status: 422 });
  const f = await db.expenseAttachment.findUnique({ where: { id } });
  if (!f) return new Response(null, { status: 404 });
  const e = await db.expense.findUniqueOrThrow({ where: { id: f.expenseId } });
  const revision = await db.expenseRevision.findFirst({
    where: { expenseId: e.id },
    orderBy: { version: "desc" },
  });
  if (
    !["OWNER", "ACCOUNTANT"].includes(u.role) &&
    e.creatorId !== u.id &&
    revision?.paidById !== u.id
  )
    return new Response(null, { status: 403 });
  return new Response(Buffer.from(f.data, "base64"), {
    headers: {
      "Content-Type": f.mime,
      "Content-Disposition":
        'attachment; filename="' +
        f.filename.replace(/[^a-zA-Z0-9_. -]/g, "_") +
        '"',
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
