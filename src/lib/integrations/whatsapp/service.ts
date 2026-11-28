import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { businessDate } from "../../trading/math";
import { check, id } from "../../trading/validation";
import { allow } from "../rate-limit";
import {
  appSecret,
  configuredPhoneNumberId,
  messagingEnabled,
  messagingProvider,
  messagingStatus,
  sendsPerMinute,
} from "./config";
import { MessagingError, verifyMetaSignature } from "./provider";
import {
  buildMessage,
  KINDS,
  SourceMismatch,
  TEMPLATE_VARIABLES,
  type Kind,
} from "./messages";

type Tx = Prisma.TransactionClient;
type Row = Record<string, unknown>;
export const MAX_SEND_TRIES = 6;
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const json = (v: unknown) =>
  JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
// Indian 10-digit mobiles get country code 91; otherwise digits with country code.
export function normalizePhone(v: string) {
  const d = v.replace(/\D/g, "").replace(/^0+/, "");
  return d.length === 10 ? "91" + d : d;
}

// Called inside business transactions: a single idempotent insert, so messaging
// can never block or roll back an order, invoice or payment.
export async function enqueueNotification(
  tx: Tx,
  kind: Kind,
  customerId: string,
  sourceType: string,
  sourceId: string,
  dedupeKey: string,
  requestedBy?: string,
) {
  if (!messagingEnabled()) return false;
  const n =
    await tx.$executeRaw`INSERT INTO "NotificationOutbox"(id,kind,"customerId","sourceType","sourceId","dedupeKey","requestedBy") VALUES (${randomUUID()},${kind},${customerId},${sourceType},${sourceId},${dedupeKey},${requestedBy ?? null}) ON CONFLICT ("dedupeKey") DO NOTHING`;
  return n > 0;
}

class AlreadyHandled extends Error {}
// Attempts for one notification are serialised by an advisory lock. A SENDING
// claim is only allowed from a queued or retry state, so it happens once.
async function attempt(
  outboxId: string,
  data: Omit<
    Prisma.NotificationAttemptUncheckedCreateInput,
    "id" | "outboxId" | "attempt"
  >,
) {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"notification:" + outboxId}))`;
    const last = await tx.notificationAttempt.findFirst({
      where: { outboxId },
      orderBy: { attempt: "desc" },
    });
    if (data.outcome === "SENDING" && last && last.outcome !== "RETRY")
      throw new AlreadyHandled();
    return tx.notificationAttempt.create({
      data: {
        id: randomUUID(),
        outboxId,
        attempt: (last?.attempt ?? 0) + 1,
        ...data,
      },
    });
  });
}

// Sends one queued notification. A SENDING row claims it first (unique attempt
// number), so two workers cannot both send it. A claim left without outcome for
// 10 minutes becomes UNKNOWN and is not resent automatically.
export async function sendNotification(outboxId: string, actorId?: string) {
  const o = await db.notificationOutbox.findUniqueOrThrow({
    where: { id: outboxId },
  });
  const [consent] = await db.$queryRaw<
    { status: string; phone: string; disabledKinds: string[] }[]
  >`SELECT status,phone,"disabledKinds" FROM "CurrentMessagingConsent" WHERE "customerId"=${o.customerId}`;
  const [template] = await db.$queryRaw<
    {
      id: string;
      name: string;
      language: string;
      approval: string;
      active: boolean;
      documentHeader: boolean;
    }[]
  >`SELECT * FROM "CurrentWhatsAppTemplate" WHERE kind=${o.kind}`;
  const skip = (detail: string) =>
    attempt(o.id, { outcome: "SKIPPED", detail, actorId }).then(() => ({
      outcome: "SKIPPED",
      detail,
    }));
  if (!consent || consent.status !== "OPTED_IN")
    return skip("Customer has not opted in to WhatsApp messages");
  if (consent.disabledKinds.includes(o.kind))
    return skip("Customer disabled this message type");
  if (!template || template.approval !== "APPROVED" || !template.active)
    return skip("No approved active template for " + o.kind);
  let message;
  try {
    message = await buildMessage(o);
  } catch (e) {
    const detail =
      e instanceof SourceMismatch ? e.message : "Source record unavailable";
    await attempt(o.id, { outcome: "FAILED", detail, actorId });
    return { outcome: "FAILED", detail };
  }
  const provider = messagingProvider();
  // Only real provider sends count toward the per-minute limit; a deferred
  // notification stays queued for the next worker run.
  if (!allow("whatsapp:send", sendsPerMinute()))
    return { outcome: "DEFERRED", detail: "Send rate limit reached" };
  let claim;
  try {
    claim = await attempt(o.id, {
      outcome: "SENDING",
      templateId: template.id,
      phone: consent.phone,
      variables: json(message.values),
      detail: "Claimed for sending",
      actorId,
    });
  } catch (e) {
    if (
      e instanceof AlreadyHandled ||
      (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    )
      return {
        outcome: "SKIPPED",
        detail: "Already claimed or handled by another worker",
      };
    throw e;
  }
  try {
    const r = await provider.sendTemplate({
      to: consent.phone,
      name: template.name,
      language: template.language,
      parameters: message.parameters,
      document: template.documentHeader ? message.document : undefined,
    });
    await db.$transaction(async (tx) => {
      await tx.notificationAttempt.create({
        data: {
          id: randomUUID(),
          outboxId: o.id,
          attempt: claim.attempt + 1,
          outcome: "SENT",
          templateId: template.id,
          phone: consent.phone,
          variables: json(message.values),
          providerMessageId: r.messageId,
          detail: "Accepted by " + provider.name,
          actorId,
        },
      });
      await tx.whatsAppMessage.create({
        data: {
          id: randomUUID(),
          direction: "OUT",
          customerId: o.customerId,
          phone: consent.phone,
          providerMessageId: r.messageId,
          outboxId: o.id,
          type: "template",
          body: (template.name + ": " + message.parameters.join(" | ")).slice(
            0,
            4096,
          ),
          sentAt: new Date(),
        },
      });
    });
    return { outcome: "SENT", detail: r.messageId };
  } catch (e) {
    const err =
      e instanceof MessagingError
        ? e
        : new MessagingError("Send failed", "UNKNOWN", true);
    const tries = await db.notificationAttempt.count({
      where: { outboxId: o.id, outcome: "SENDING" },
    });
    const outcome = !err.retryable
      ? "FAILED"
      : tries >= MAX_SEND_TRIES
        ? "DEAD"
        : "RETRY";
    await db.notificationAttempt.create({
      data: {
        id: randomUUID(),
        outboxId: o.id,
        attempt: claim.attempt + 1,
        outcome,
        errorCode: err.code.slice(0, 40),
        detail: err.message.slice(0, 500),
        nextAttemptAt:
          outcome === "RETRY"
            ? new Date(Date.now() + Math.min(2 ** tries, 360) * 60000)
            : null,
        actorId,
      },
    });
    return { outcome, detail: err.message };
  }
}

export async function processNotifications(limit = 25) {
  if (messagingStatus().problem) return [];
  await db.$executeRaw`INSERT INTO "NotificationAttempt"(id,"outboxId",attempt,outcome,detail) SELECT gen_random_uuid()::text,id,attempts+1,'UNKNOWN','Send outcome unknown (worker interrupted); not resent automatically to avoid duplicates' FROM "NotificationState" WHERE status='SENDING' AND "lastAttemptAt"<now()-interval '10 minutes' ON CONFLICT DO NOTHING`;
  const due = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "NotificationState" WHERE status='QUEUED' OR (status='RETRY' AND "nextAttemptAt"<=now()) ORDER BY "createdAt" LIMIT ${limit}`;
  const out = [];
  for (const d of due) {
    out.push({
      id: d.id,
      ...(await sendNotification(d.id).catch(() => ({
        outcome: "ERROR",
        detail: "Worker error; will retry",
      }))),
    });
  }
  return out;
}

// ---------- staff commands ----------
const evidence = z.string().trim().min(5).max(2000);
export const messagingCommand = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("configureTemplate"),
      kind: z.enum(KINDS),
      name: z
        .string()
        .trim()
        .regex(/^[a-z0-9_]{1,512}$/),
      language: z
        .string()
        .trim()
        .regex(/^[a-z]{2,3}(_[A-Z]{2})?$/),
      approval: z.enum([
        "APPROVED",
        "PENDING",
        "REJECTED",
        "PAUSED",
        "DISABLED",
      ]),
      active: z.boolean(),
      documentHeader: z.boolean().default(false),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("setConsent"),
      customerId: id,
      status: z.enum(["OPTED_IN", "OPTED_OUT"]),
      phone: z.string().trim().min(8).max(20),
      disabledKinds: z.array(z.enum(KINDS)).max(7).default([]),
      evidence,
    })
    .strict(),
  z
    .object({
      type: z.literal("sendOutstandingReminders"),
      customerId: id.optional(),
    })
    .strict(),
  z
    .object({ type: z.literal("sendCustomerStatement"), customerId: id })
    .strict(),
  z
    .object({
      type: z.literal("retryNotification"),
      outboxId: id,
      acknowledgeDuplicateRisk: z.boolean().default(false),
    })
    .strict(),
  z.object({ type: z.literal("processNotifications") }).strict(),
]);
export type MessagingCommand = z.infer<typeof messagingCommand>;
const roles: Record<MessagingCommand["type"], string[]> = {
  configureTemplate: ["OWNER"],
  setConsent: ["OWNER", "ACCOUNTANT", "SALES"],
  sendOutstandingReminders: ["OWNER", "ACCOUNTANT"],
  sendCustomerStatement: ["OWNER", "ACCOUNTANT"],
  retryNotification: ["OWNER", "ACCOUNTANT"],
  processNotifications: ["OWNER", "ACCOUNTANT"],
};
export const messagingEnvelope = z
  .object({ requestId: z.uuid(), command: messagingCommand })
  .strict();

export async function executeMessagingCommand(actorId: string, input: unknown) {
  const e = messagingEnvelope.parse(input),
    c = e.command,
    hash = sha(JSON.stringify(c));
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(
    actor?.active && actor.id !== "system-payment-gateway",
    "Unauthorised",
    401,
  );
  check(roles[c.type].includes(actor.role), "Forbidden", 403);
  const prior = await db.financialOperation.findUnique({
    where: { requestId: e.requestId },
  });
  if (prior) {
    check(
      prior.actorId === actorId && prior.hash === hash,
      "Idempotency key belongs to another operation",
    );
    return prior.result;
  }
  let result: unknown;
  const record = (tx: Tx, value: unknown) =>
    Promise.all([
      tx.financialOperation.create({
        data: {
          requestId: e.requestId,
          actorId,
          hash,
          command: json(c),
          result: json(value),
        },
      }),
      tx.auditLog.create({
        data: {
          actorId,
          action: c.type,
          entityType: "Messaging",
          entityId: String((value as { id?: string }).id ?? e.requestId),
          requestId: e.requestId,
        },
      }),
    ]);
  switch (c.type) {
    case "configureTemplate": {
      result = await db.$transaction(async (tx) => {
        const last = await tx.whatsAppTemplate.findFirst({
          where: { kind: c.kind },
          orderBy: { version: "desc" },
        });
        const t = await tx.whatsAppTemplate.create({
          data: {
            id: randomUUID(),
            kind: c.kind,
            version: (last?.version ?? 0) + 1,
            name: c.name,
            language: c.language,
            category: "UTILITY",
            variables: TEMPLATE_VARIABLES[c.kind],
            documentHeader: c.documentHeader,
            approval: c.approval,
            active: c.active,
            actorId,
            evidence: c.evidence,
          },
        });
        await record(tx, t);
        return t;
      });
      break;
    }
    case "setConsent": {
      const phone = normalizePhone(c.phone);
      check(
        /^[1-9]\d{7,14}$/.test(phone),
        "Phone must include country code (8-15 digits)",
        422,
      );
      result = await db.$transaction(async (tx) => {
        check(
          await tx.customer.findUnique({ where: { id: c.customerId } }),
          "Customer not found",
          404,
        );
        const r = await tx.messagingConsent.create({
          data: {
            id: randomUUID(),
            customerId: c.customerId,
            status: c.status,
            phone,
            disabledKinds: c.disabledKinds,
            source: "STAFF",
            actorId,
            evidence: c.evidence,
          },
        });
        await record(tx, r);
        return r;
      });
      break;
    }
    case "sendOutstandingReminders": {
      check(messagingEnabled(), "WhatsApp is not configured", 503);
      const today = businessDate();
      result = await db.$transaction(async (tx) => {
        const due = await tx.$queryRaw<
          { id: string; customerId: string }[]
        >`SELECT b.id,b."customerId" FROM "InvoiceBalances" b JOIN "Invoice" i ON i.id=b.id JOIN "CurrentMessagingConsent" c ON c."customerId"=b."customerId" AND c.status='OPTED_IN' WHERE b.status='POSTED' AND NOT b.reversed AND b.total-b.credited-b.paid>0 AND i."dueDate"<${today} AND (${c.customerId ?? ""}='' OR b."customerId"=${c.customerId ?? ""}) LIMIT 500`;
        let queued = 0;
        for (const d of due)
          if (
            await enqueueNotification(
              tx,
              "OUTSTANDING_REMINDER",
              d.customerId,
              "Invoice",
              d.id,
              "OUTSTANDING_REMINDER:" + d.id + ":" + today,
              actorId,
            )
          )
            queued++;
        const value = { id: e.requestId, eligible: due.length, queued };
        await record(tx, value);
        return value;
      });
      break;
    }
    case "sendCustomerStatement": {
      check(messagingEnabled(), "WhatsApp is not configured", 503);
      result = await db.$transaction(async (tx) => {
        check(
          await tx.customer.findUnique({ where: { id: c.customerId } }),
          "Customer not found",
          404,
        );
        await enqueueNotification(
          tx,
          "CUSTOMER_STATEMENT",
          c.customerId,
          "Customer",
          c.customerId,
          "CUSTOMER_STATEMENT:" + c.customerId + ":" + e.requestId,
          actorId,
        );
        const value = { id: e.requestId, queued: true };
        await record(tx, value);
        return value;
      });
      break;
    }
    case "retryNotification": {
      const [s] = await db.$queryRaw<
        { status: string }[]
      >`SELECT status FROM "NotificationState" WHERE id=${c.outboxId}`;
      check(s, "Notification not found", 404);
      check(
        ["FAILED", "DEAD", "SKIPPED", "UNKNOWN"].includes(s.status),
        "Only failed, dead, skipped or unknown notifications can be retried",
        409,
      );
      check(
        s.status !== "UNKNOWN" || c.acknowledgeDuplicateRisk,
        "This message may already have been delivered; acknowledge the duplicate risk to resend",
        409,
      );
      await attempt(c.outboxId, {
        outcome: "RETRY",
        detail: "Manual retry requested",
        nextAttemptAt: new Date(),
        actorId,
      });
      const sent = await sendNotification(c.outboxId, actorId);
      result = await db.$transaction(async (tx) => {
        const value = { id: c.outboxId, ...sent };
        await record(tx, value);
        return value;
      });
      break;
    }
    case "processNotifications": {
      const sent = await processNotifications(50);
      result = await db.$transaction(async (tx) => {
        const value = {
          id: e.requestId,
          processed: sent.length,
          results: sent.map((s) => s.outcome),
        };
        await record(tx, value);
        return value;
      });
      break;
    }
  }
  return result;
}

// ---------- inbound webhook ----------
const STOP = new Set([
  "STOP",
  "UNSUBSCRIBE",
  "STOP ALL",
  "OPT OUT",
  "OPTOUT",
  "CANCEL",
]);
const START = new Set(["START", "SUBSCRIBE", "OPT IN", "UNSTOP"]);
// A shop replying one of these (or tapping a "Confirm" quick reply) confirms
// its latest unconfirmed delivery receipt from the last 3 days.
const CONFIRM = new Set([
  "CONFIRM",
  "CONFIRMED",
  "CONFIRM RECEIPT",
  "OK",
  "OKAY",
  "YES",
  "RECEIVED",
]);
async function customersForPhone(tx: Tx, phone: string) {
  return tx.$queryRaw<
    { id: string; consent: string | null; consentPhone: string | null }[]
  >`SELECT c.id,cc.status consent,cc.phone "consentPhone" FROM "Customer" c LEFT JOIN "CurrentMessagingConsent" cc ON cc."customerId"=c.id
    WHERE cc.phone=${phone} OR regexp_replace(COALESCE(c.whatsapp,''),'\\D','','g') IN (${phone},substr(${phone},3)) OR regexp_replace(c.mobile,'\\D','','g') IN (${phone},substr(${phone},3))`;
}
const MEDIA_TYPES = new Set(["image", "audio", "video", "document", "sticker"]);
const MEDIA_LABEL: Record<string, string> = {
  image: "📷 Photo",
  audio: "🎤 Voice note",
  video: "🎥 Video",
  document: "📄 Document",
  sticker: "Sticker",
};
export function verifyWebhookChallenge(params: URLSearchParams, token: string) {
  return params.get("hub.mode") === "subscribe" &&
    token.length >= 16 &&
    params.get("hub.verify_token") === token
    ? params.get("hub.challenge")
    : null;
}
export async function receiveWhatsAppWebhook(raw: string, signature: string) {
  const status = messagingStatus();
  if (status.provider === "disabled" || !status.appSecretConfigured)
    return { status: 503, body: { error: "WhatsApp not configured" } };
  if (!verifyMetaSignature(raw, signature, appSecret()))
    return { status: 401, body: { error: "Invalid signature" } };
  let body: Row;
  try {
    body = JSON.parse(raw);
  } catch {
    return { status: 400, body: { error: "Invalid JSON" } };
  }
  if (body.object !== "whatsapp_business_account")
    return { status: 200, body: { ignored: true } };
  const phoneNumberId = configuredPhoneNumberId();
  const counts = {
    statuses: 0,
    messages: 0,
    optOuts: 0,
    optIns: 0,
    ignored: 0,
  };
  try {
    await db.$transaction(async (tx) => {
      const items = ((body.entry as Row[] | undefined) ?? [])
        .flatMap((e) => (e.changes as Row[] | undefined) ?? [])
        .reduce(
          (n, ch) =>
            n +
            (((ch.value as Row)?.statuses as unknown[]) ?? []).length +
            (((ch.value as Row)?.messages as unknown[]) ?? []).length,
          0,
        );
      await tx.whatsAppWebhook.create({
        data: { id: randomUUID(), bodyHash: sha(raw), items },
      });
      for (const entry of (body.entry as Row[] | undefined) ?? [])
        for (const change of (entry.changes as Row[] | undefined) ?? []) {
          const value = (change.value ?? {}) as Row;
          // Only events for this business phone number are accepted.
          if (
            change.field !== "messages" ||
            (value.metadata as Row | undefined)?.phone_number_id !==
              phoneNumberId
          ) {
            counts.ignored++;
            continue;
          }
          for (const s of (value.statuses as Row[] | undefined) ?? []) {
            const st = String(s.status);
            if (
              !["sent", "delivered", "read", "played", "failed"].includes(st) ||
              typeof s.id !== "string"
            )
              continue;
            const err = ((s.errors as Row[] | undefined) ?? [])[0];
            const n =
              await tx.$executeRaw`INSERT INTO "WhatsAppMessageStatus"(id,"providerMessageId",status,"errorCode",detail,"statusAt") VALUES (${randomUUID()},${s.id.slice(0, 200)},${st},${err?.code != null ? String(err.code).slice(0, 40) : null},${String(err?.title ?? "").slice(0, 300)},${new Date(Number(s.timestamp) > 0 ? Number(s.timestamp) * 1000 : Date.now())}) ON CONFLICT DO NOTHING`;
            counts.statuses += n;
          }
          for (const m of (value.messages as Row[] | undefined) ?? []) {
            const from = normalizePhone(String(m.from ?? ""));
            if (!/^\d{6,15}$/.test(from) || typeof m.id !== "string") continue;
            // Photos, voice notes, videos and documents keep only Meta's media
            // id; the owner's inbox downloads them on demand.
            const media = MEDIA_TYPES.has(String(m.type))
              ? ((m[String(m.type)] as Row | undefined) ?? {})
              : null;
            const mediaId =
              media && typeof media.id === "string"
                ? media.id.slice(0, 200)
                : null;
            const mimeType =
              media && typeof media.mime_type === "string"
                ? media.mime_type.slice(0, 100)
                : null;
            const text =
              m.type === "text"
                ? String((m.text as Row | undefined)?.body ?? "")
                : m.type === "button"
                  ? String((m.button as Row | undefined)?.text ?? "")
                  : m.type === "interactive"
                    ? String(
                        (
                          ((m.interactive as Row | undefined)?.button_reply ??
                            (m.interactive as Row | undefined)?.list_reply) as
                            Row | undefined
                        )?.title ?? "[reply]",
                      )
                    : media
                      ? String(media.caption ?? "") ||
                        MEDIA_LABEL[String(m.type)]
                      : "[" +
                        String(m.type ?? "unknown").slice(0, 30) +
                        " message]";
            const matches = await customersForPhone(tx, from);
            const customerId = matches.length === 1 ? matches[0].id : null;
            const note =
              matches.length === 1
                ? ""
                : matches.length
                  ? "Multiple customers share this number; not linked"
                  : "Unknown sender";
            const n =
              await tx.$executeRaw`INSERT INTO "WhatsAppMessage"(id,direction,"customerId",phone,"providerMessageId",type,body,"matchNote","sentAt","mediaId","mimeType") VALUES (${randomUUID()},'IN',${customerId},${from},${m.id.slice(0, 200)},${String(m.type ?? "unknown").slice(0, 40)},${(text || " ").slice(0, 4096)},${note},${new Date(Number(m.timestamp) > 0 ? Number(m.timestamp) * 1000 : Date.now())},${mediaId},${mimeType}) ON CONFLICT ("providerMessageId") DO NOTHING`;
            if (!n) continue;
            counts.messages++;
            const word = text.trim().toUpperCase();
            // Opt-out applies to every customer using this number; opt-in only restores an earlier consent for it.
            if (STOP.has(word))
              for (const c of matches.filter(
                (x) => x.consent === "OPTED_IN" && x.consentPhone === from,
              )) {
                await tx.messagingConsent.create({
                  data: {
                    id: randomUUID(),
                    customerId: c.id,
                    status: "OPTED_OUT",
                    phone: from,
                    source: "INBOUND",
                    evidence:
                      "Customer sent " +
                      word +
                      " via WhatsApp " +
                      m.id.slice(0, 80),
                  },
                });
                counts.optOuts++;
              }
            if (CONFIRM.has(word.replace(/[^A-Z ]/g, "").trim()) && customerId)
              await tx.$executeRaw`UPDATE "DeliveryReceipt" SET "confirmedAt"=now(),"confirmedVia"='WHATSAPP'
                WHERE id=(SELECT id FROM "DeliveryReceipt" WHERE "customerId"=${customerId} AND "confirmedAt" IS NULL AND "cancelledAt" IS NULL
                  AND "createdAt">now()-interval '3 days' ORDER BY "createdAt" DESC LIMIT 1)`;
            if (START.has(word))
              for (const c of matches.filter(
                (x) => x.consent === "OPTED_OUT" && x.consentPhone === from,
              )) {
                await tx.messagingConsent.create({
                  data: {
                    id: randomUUID(),
                    customerId: c.id,
                    status: "OPTED_IN",
                    phone: from,
                    source: "INBOUND",
                    evidence:
                      "Customer sent " +
                      word +
                      " via WhatsApp " +
                      m.id.slice(0, 80),
                  },
                });
                counts.optIns++;
              }
          }
        }
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      return { status: 200, body: { received: true, duplicate: true } };
    throw e;
  }
  return { status: 200, body: { received: true, ...counts } };
}
