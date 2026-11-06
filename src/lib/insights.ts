import { db } from "@/lib/db";
import { businessDate } from "@/lib/trading/math";

// Owner/Accountant work queues and receivable risk. Read-only server queries used
// by the layout (badges) and the dashboard; no API contract is involved.
export type Attention = {
  pendingVerification: number;
  expenseApprovals: number;
  handoversToCount: number;
  overdueInvoices: number;
  overdueAmount: string;
  failedNotifications: number;
  failedGatewayEvents: number;
};
export async function attentionCounts(role: string): Promise<Attention | null> {
  if (!["OWNER", "ACCOUNTANT"].includes(role)) return null;
  const today = businessDate();
  const [r] = await db.$queryRaw<Record<string, unknown>[]>`SELECT
    (SELECT count(*) FROM "PaymentBalances" WHERE status='PENDING_VERIFICATION' AND method<>'CASH')::int AS "pendingVerification",
    (SELECT count(*) FROM "ExpenseState" WHERE status='SUBMITTED')::int AS "expenseApprovals",
    (SELECT count(*) FROM "CashTransferState" WHERE status IN ('SUBMITTED','DISCREPANCY'))::int AS "handoversToCount",
    (SELECT count(*) FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${today})::int AS "overdueInvoices",
    (SELECT COALESCE(sum(b.total-b.credited-b.paid),0) FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${today})::text AS "overdueAmount",
    (SELECT count(*) FROM "NotificationState" WHERE status IN ('FAILED','DEAD','UNKNOWN'))::int AS "failedNotifications",
    (SELECT count(*) FROM "GatewayEventState" WHERE status IN ('FAILED','DEAD'))::int AS "failedGatewayEvents"`;
  return r as Attention;
}

export type QueueItem = {
  key: string;
  label: string;
  count: number;
  amount: number | null;
  oldest: string | null;
  owner: string;
  action: string;
  href: string;
  tone: "danger" | "warn" | "";
};
export type Receivables = {
  open: number;
  overdue: number;
  buckets: { label: string; amount: number; count: number }[];
  top: {
    id: string;
    name: string;
    overdue: number;
    invoices: number;
    oldestDue: string;
  }[];
  queue: QueueItem[];
};
// Ageing by days past due (0-30, 31-60, 61-90, 90+), top overdue customers and
// the action queue ordered by money at risk.
export async function receivablesInsight(
  role: string,
): Promise<Receivables | null> {
  if (!["OWNER", "ACCOUNTANT"].includes(role)) return null;
  const today = businessDate();
  const buckets = await db.$queryRaw<
    { bucket: string; amount: string; n: number }[]
  >`
    SELECT CASE WHEN d<=30 THEN '0-30' WHEN d<=60 THEN '31-60' WHEN d<=90 THEN '61-90' ELSE '90+' END AS bucket,
      sum(o)::text AS amount, count(*)::int AS n
    FROM (SELECT b.total-b.credited-b.paid AS o, (${today}::date - i."dueDate"::date) AS d
      FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id
      WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${today}) x
    GROUP BY 1`;
  const [totals] = await db.$queryRaw<
    { open: string }[]
  >`SELECT COALESCE(sum(total-credited-paid),0)::text AS open FROM "InvoiceBalances" WHERE status='POSTED' AND NOT reversed AND total-credited-paid>0`;
  const top = await db.$queryRaw<
    {
      id: string;
      name: string;
      overdue: string;
      invoices: number;
      oldestDue: string;
    }[]
  >`
    SELECT c.id, c.name, sum(b.total-b.credited-b.paid)::text AS overdue, count(*)::int AS invoices, min(i."dueDate") AS "oldestDue"
    FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id JOIN "Customer" c ON c.id=b."customerId"
    WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${today}
    GROUP BY c.id, c.name ORDER BY sum(b.total-b.credited-b.paid) DESC LIMIT 6`;
  const [q] = await db.$queryRaw<
    Record<string, string | number | null>[]
  >`SELECT
    (SELECT count(*) FROM "PaymentBalances" WHERE status='PENDING_VERIFICATION' AND method<>'CASH')::int AS "verifyN",
    (SELECT COALESCE(sum(amount),0) FROM "PaymentBalances" WHERE status='PENDING_VERIFICATION' AND method<>'CASH')::text AS "verifyAmount",
    (SELECT min(date) FROM "PaymentBalances" WHERE status='PENDING_VERIFICATION' AND method<>'CASH') AS "verifyOldest",
    (SELECT count(*) FROM "CashTransferState" WHERE status IN ('SUBMITTED','DISCREPANCY'))::int AS "handoverN",
    (SELECT COALESCE(sum(expected),0) FROM "CashTransferState" WHERE status IN ('SUBMITTED','DISCREPANCY'))::text AS "handoverAmount",
    (SELECT min(date) FROM "CashTransferState" WHERE status IN ('SUBMITTED','DISCREPANCY')) AS "handoverOldest",
    (SELECT count(*) FROM "ExpenseState" WHERE status='SUBMITTED')::int AS "expenseN",
    (SELECT COALESCE(sum(amount),0) FROM "ExpenseState" WHERE status='SUBMITTED')::text AS "expenseAmount",
    (SELECT min(date) FROM "ExpenseState" WHERE status='SUBMITTED') AS "expenseOldest",
    (SELECT count(*) FROM "NotificationState" WHERE status IN ('FAILED','DEAD','UNKNOWN'))::int AS "notifyN",
    (SELECT count(*) FROM "GatewayEventState" WHERE status IN ('FAILED','DEAD'))::int AS "eventN"`;
  const order = ["0-30", "31-60", "61-90", "90+"];
  const b = order.map((label) => {
    const x = buckets.find((r) => r.bucket === label);
    return { label, amount: Number(x?.amount ?? 0), count: x?.n ?? 0 };
  });
  const overdue = b.reduce((s, x) => s + x.amount, 0);
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const oldestOverdue = top.reduce<string | null>(
    (m, t) => (!m || t.oldestDue < m ? t.oldestDue : m),
    null,
  );
  const items: QueueItem[] = [
    {
      key: "overdue",
      label: "Collect overdue receivables",
      count: b.reduce((s, x) => s + x.count, 0),
      amount: overdue,
      oldest: oldestOverdue,
      owner: "Accountant",
      action: "Review ageing",
      href: "/finance/ageing",
      tone: "danger",
    },
    {
      key: "verify",
      label: "Verify digital receipts",
      count: n(q.verifyN),
      amount: n(q.verifyAmount),
      oldest: (q.verifyOldest as string) ?? null,
      owner: "Accountant",
      action: "Verify",
      href: "/payments/verification",
      tone: "warn",
    },
    {
      key: "handover",
      label: "Count cash handovers",
      count: n(q.handoverN),
      amount: n(q.handoverAmount),
      oldest: (q.handoverOldest as string) ?? null,
      owner: "Owner / Accountant",
      action: "Count",
      href: "/payments/verification",
      tone: "warn",
    },
    {
      key: "expenses",
      label: "Approve submitted expenses",
      count: n(q.expenseN),
      amount: n(q.expenseAmount),
      oldest: (q.expenseOldest as string) ?? null,
      owner: "Owner",
      action: "Review",
      href: "/expenses/approvals",
      tone: "warn",
    },
    {
      key: "notify",
      label: "Resolve failed WhatsApp messages",
      count: n(q.notifyN),
      amount: null,
      oldest: null,
      owner: "Accountant",
      action: "Retry",
      href: "/integrations/notifications",
      tone: "",
    },
    {
      key: "events",
      label: "Retry failed payment events",
      count: n(q.eventN),
      amount: null,
      oldest: null,
      owner: "Accountant",
      action: "Retry",
      href: "/integrations/webhook-events",
      tone: "",
    },
  ];
  const queue = items
    .filter((x) => x.count > 0)
    .sort(
      (a, b2) => (b2.amount ?? -1) - (a.amount ?? -1) || b2.count - a.count,
    );
  return {
    open: Number(totals?.open ?? 0),
    overdue,
    buckets: b,
    top: top.map((t) => ({ ...t, overdue: Number(t.overdue) })),
    queue,
  };
}
