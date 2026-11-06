import { db } from "@/lib/db";
import { check } from "../../trading/validation";
import { messagingStatus } from "./config";
import { KINDS, TEMPLATE_VARIABLES } from "./messages";

type Row = Record<string, unknown>;
const plain = <T>(v: T) => JSON.parse(JSON.stringify(v)) as T;

export async function readMessaging(
  userId: string,
  resource: string,
  q: { q?: string; status?: string; customerId?: string },
) {
  const user = await db.user.findUnique({ where: { id: userId } });
  const admin = !!user?.active && ["OWNER", "ACCOUNTANT"].includes(user.role);
  check(
    user?.active &&
      (admin || (user.role === "SALES" && resource === "consent")),
    "Forbidden",
    403,
  );
  const term = "%" + (q.q ?? "").trim().slice(0, 80) + "%";
  switch (resource) {
    case "status": {
      const [c] = await db.$queryRaw<Row[]>`SELECT
        (SELECT count(*) FROM "NotificationState" WHERE status IN ('QUEUED','RETRY'))::int AS queued,
        (SELECT count(*) FROM "NotificationState" WHERE status='FAILED')::int AS failed,
        (SELECT count(*) FROM "NotificationState" WHERE status='DEAD')::int AS dead,
        (SELECT count(*) FROM "NotificationState" WHERE status='UNKNOWN')::int AS unknown,
        (SELECT count(*) FROM "NotificationState" WHERE status='SENT')::int AS sent,
        (SELECT count(*) FROM "CurrentMessagingConsent" WHERE status='OPTED_IN')::int AS "optedIn",
        (SELECT count(*) FROM "CurrentWhatsAppTemplate" WHERE approval='APPROVED' AND active)::int AS "approvedTemplates",
        (SELECT max("receivedAt") FROM "WhatsAppWebhook") AS "lastWebhookAt"`;
      return plain({ messaging: messagingStatus(), ...c });
    }
    case "templates": {
      const history = await db.whatsAppTemplate.findMany({
        orderBy: [{ kind: "asc" }, { version: "desc" }],
        take: 200,
      });
      return plain({
        kinds: KINDS.map((k) => ({
          id: k,
          kind: k,
          variables: TEMPLATE_VARIABLES[k],
          current: history.find((t) => t.kind === k) ?? null,
        })),
        history,
      });
    }
    case "consent":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT c.id,c.name,c.code,c.mobile,c.whatsapp,cc.status,cc.phone,cc."disabledKinds",cc.source,cc."createdAt" AS "consentAt"
          FROM "Customer" c LEFT JOIN "CurrentMessagingConsent" cc ON cc."customerId"=c.id
          WHERE c.active AND (c.name ILIKE ${term} OR c.code ILIKE ${term} OR c.mobile ILIKE ${term}) ORDER BY cc."createdAt" DESC NULLS LAST,c."createdAt" DESC LIMIT 100`,
      );
    case "notifications":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT n.id,n.kind,n.status,n.attempts,n.detail,n."errorCode",n.delivery,n."nextAttemptAt",n."createdAt",n."lastAttemptAt",n."providerMessageId",c.name AS customer
          FROM "NotificationState" n JOIN "Customer" c ON c.id=n."customerId"
          WHERE (${q.status ?? ""}='' OR n.status=${q.status ?? ""}) AND (c.name ILIKE ${term} OR n.kind ILIKE ${term}) ORDER BY n."createdAt" DESC LIMIT 100`,
      );
    case "messages":
      return plain(
        await db.$queryRaw<
          Row[]
        >`SELECT m.id,m.direction,m.phone,m.type,m.body,m."matchNote",m."sentAt",m."providerMessageId",c.name AS customer,
          (SELECT s.status FROM "WhatsAppMessageStatus" s WHERE s."providerMessageId"=m."providerMessageId" ORDER BY CASE s.status WHEN 'failed' THEN 5 WHEN 'read' THEN 4 WHEN 'played' THEN 4 WHEN 'delivered' THEN 3 ELSE 2 END DESC LIMIT 1) AS delivery
          FROM "WhatsAppMessage" m LEFT JOIN "Customer" c ON c.id=m."customerId"
          WHERE (${q.customerId ?? ""}='' OR m."customerId"=${q.customerId ?? ""}) AND (COALESCE(c.name,'') ILIKE ${term} OR m.phone ILIKE ${term} OR m.body ILIKE ${term}) ORDER BY m."sentAt" DESC LIMIT 200`,
      );
  }
  check(false, "Unknown resource", 404);
}
