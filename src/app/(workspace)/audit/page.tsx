import { requireUser } from "@/lib/session";
import { PageHeader } from "@/ui/kit";
import { db } from "@/lib/db";
import Link from "next/link";
export const metadata = { title: "Audit trail" };
export default async function Audit({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireUser("audit");
  const params = await searchParams;
  const q = (params.q ?? "").slice(0, 100);
  const page = Math.max(1, Math.min(100000, Number(params.page) || 1));
  const events = await db.auditLog.findMany({
    where: q
      ? {
          OR: [
            { action: { contains: q, mode: "insensitive" } },
            { entityId: { contains: q, mode: "insensitive" } },
            { requestId: { contains: q, mode: "insensitive" } },
            { actor: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {},
    take: 51,
    skip: (Math.floor(page) - 1) * 50,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { actor: { select: { name: true } } },
  });
  const operations = await db.tradingOperation.findMany({
    where: { requestId: { in: events.map((e) => e.requestId) } },
    select: { requestId: true, result: true },
  });
  const results = new Map(operations.map((o) => [o.requestId, o.result]));
  const href = (n: number) =>
    "/audit?" + new URLSearchParams({ q, page: String(n) });
  return (
    <>
      <PageHeader
        eyebrow="Control"
        title="Audit trail"
        description="Immutable events. Times shown in Asia/Kolkata."
      />
      <form className="filters">
        <label>
          Search employee, action, record or request ID
          <input name="q" defaultValue={q} />
        </label>
        <button>Search audit</button>
      </form>
      <section className="panel table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Employee</th>
              <th>Action</th>
              <th>Record</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {events.slice(0, 50).map((e) => (
              <tr key={e.id}>
                <td>
                  {e.createdAt.toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </td>
                <td>{e.actor?.name ?? "System"}</td>
                <td>{e.action}</td>
                <td>
                  {e.entityType}
                  <br />
                  {e.entityId}
                </td>
                <td>
                  <details>
                    <summary>Request and saved result</summary>
                    <p>{e.requestId}</p>
                    <pre className="history-json">
                      {JSON.stringify(results.get(e.requestId) ?? {}, null, 2)}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!events.length && <p>No matching audit events.</p>}
      </section>
      <div className="pagination">
        {page > 1 && <Link href={href(page - 1)}>Previous page</Link>}
        <span>Page {page}</span>
        {events.length > 50 && <Link href={href(page + 1)}>Next page</Link>}
      </div>
    </>
  );
}
