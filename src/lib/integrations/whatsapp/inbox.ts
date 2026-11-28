import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { check, TradingError } from "../../trading/validation";
import { allow } from "../rate-limit";
import { messagingProvider, messagingStatus, sendsPerMinute } from "./config";
import { MessagingError } from "./provider";

// The owner's WhatsApp inbox: shops' replies to receipts and reminders, and
// the owner's own typed answers. Meta allows free text only within 24 hours of
// the shop's last message; after that only approved templates can be sent.

export const REPLY_WINDOW_HOURS = 24;
const phoneRe = /^\d{6,15}$/;

export type Thread = {
  phone: string;
  customerId: string | null;
  name: string | null;
  lastAt: string;
  lastText: string;
  lastDirection: "IN" | "OUT";
  unread: number;
  canReply: boolean;
};
export async function listThreads(limit = 100): Promise<Thread[]> {
  const rows = await db.$queryRaw<
    {
      phone: string;
      customerId: string | null;
      name: string | null;
      lastAt: Date;
      lastText: string;
      lastDirection: "IN" | "OUT";
      unread: number;
      lastIn: Date | null;
    }[]
  >`
    WITH last AS (
      SELECT DISTINCT ON (phone) phone, "customerId", body, direction, "sentAt"
      FROM "WhatsAppMessage" ORDER BY phone, "sentAt" DESC, "createdAt" DESC
    )
    SELECT l.phone,
      COALESCE(l."customerId",(SELECT "customerId" FROM "WhatsAppMessage" w WHERE w.phone=l.phone AND w."customerId" IS NOT NULL ORDER BY "sentAt" DESC LIMIT 1)) AS "customerId",
      c.name, l."sentAt" AS "lastAt", l.body AS "lastText", l.direction AS "lastDirection",
      (SELECT count(*)::int FROM "WhatsAppMessage" u WHERE u.phone=l.phone AND u.direction='IN' AND u."createdAt">COALESCE((SELECT max(r."readUpTo") FROM "WhatsAppReadMark" r WHERE r.phone=l.phone),'-infinity')) AS unread,
      (SELECT max("sentAt") FROM "WhatsAppMessage" i WHERE i.phone=l.phone AND i.direction='IN') AS "lastIn"
    FROM last l
    LEFT JOIN "Customer" c ON c.id=COALESCE(l."customerId",(SELECT "customerId" FROM "WhatsAppMessage" w WHERE w.phone=l.phone AND w."customerId" IS NOT NULL ORDER BY "sentAt" DESC LIMIT 1))
    ORDER BY (SELECT count(*)::int FROM "WhatsAppMessage" u WHERE u.phone=l.phone AND u.direction='IN' AND u."createdAt">COALESCE((SELECT max(r."readUpTo") FROM "WhatsAppReadMark" r WHERE r.phone=l.phone),'-infinity')) > 0 DESC, l."sentAt" DESC
    LIMIT ${limit}`;
  return rows.map((r) => ({
    phone: r.phone,
    customerId: r.customerId,
    name: r.name,
    lastAt: r.lastAt.toISOString(),
    lastText: r.lastText,
    lastDirection: r.lastDirection,
    unread: r.unread,
    canReply: withinWindow(r.lastIn),
  }));
}

const withinWindow = (lastIn: Date | null, now = Date.now()) =>
  !!lastIn && now - lastIn.getTime() < REPLY_WINDOW_HOURS * 3600_000;

export type InboxMessage = {
  id: string;
  direction: "IN" | "OUT";
  type: string;
  text: string;
  at: string;
  hasMedia: boolean;
  mimeType: string | null;
  status: string | null;
  sentBy: string | null;
  automatic: boolean;
};
export async function threadFor(phone: string) {
  check(phoneRe.test(phone), "Chat not found", 404);
  const rows = await db.$queryRaw<
    {
      id: string;
      direction: "IN" | "OUT";
      type: string;
      body: string;
      sentAt: Date;
      mediaId: string | null;
      mimeType: string | null;
      outboxId: string | null;
      sentByName: string | null;
      status: string | null;
      customerId: string | null;
    }[]
  >`
    SELECT m.id,m.direction,m.type,m.body,m."sentAt",m."mediaId",m."mimeType",m."outboxId",u.name AS "sentByName",m."customerId",
      (SELECT s.status FROM "WhatsAppMessageStatus" s WHERE s."providerMessageId"=m."providerMessageId" ORDER BY s."statusAt" DESC LIMIT 1) AS status
    FROM "WhatsAppMessage" m LEFT JOIN "User" u ON u.id=m."sentBy"
    WHERE m.phone=${phone}
    ORDER BY m."sentAt", m."createdAt"
    LIMIT 500`;
  check(rows.length, "Chat not found", 404);
  const customerId =
    [...rows].reverse().find((r) => r.customerId)?.customerId ?? null;
  const customer = customerId
    ? await db.customer.findUnique({
        where: { id: customerId },
        select: { id: true, name: true },
      })
    : null;
  const lastIn = [...rows].reverse().find((r) => r.direction === "IN");
  const messages: InboxMessage[] = rows.map((r) => ({
    id: r.id,
    direction: r.direction,
    type: r.type,
    text: r.body,
    at: r.sentAt.toISOString(),
    hasMedia: !!r.mediaId,
    mimeType: r.mimeType,
    status: r.status,
    sentBy: r.sentByName,
    automatic: !!r.outboxId,
  }));
  return {
    phone,
    customer,
    messages,
    canReply: withinWindow(lastIn?.sentAt ?? null),
    windowEndsAt: lastIn
      ? new Date(
          lastIn.sentAt.getTime() + REPLY_WINDOW_HOURS * 3600_000,
        ).toISOString()
      : null,
  };
}

export async function markThreadRead(phone: string, actorId: string) {
  if (!phoneRe.test(phone)) return 0;
  // Append-only: one mark says everything up to now from this number is seen.
  return db.$executeRaw`INSERT INTO "WhatsAppReadMark"(id,phone,"readUpTo","actorId")
    SELECT ${randomUUID()},${phone},clock_timestamp(),${actorId}
    WHERE EXISTS(SELECT 1 FROM "WhatsAppMessage" m WHERE m.phone=${phone} AND m.direction='IN'
      AND m."createdAt">COALESCE((SELECT max("readUpTo") FROM "WhatsAppReadMark" r WHERE r.phone=${phone}),'-infinity'))`;
}

export async function unreadWhatsApp() {
  const [r] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "WhatsAppMessage" m WHERE m.direction='IN'
      AND m."createdAt">COALESCE((SELECT max("readUpTo") FROM "WhatsAppReadMark" r WHERE r.phone=m.phone),'-infinity')`;
  return r?.n ?? 0;
}

const replyInput = z
  .object({
    phone: z.string().regex(phoneRe),
    text: z.string().trim().min(1, "Type a message").max(2000),
  })
  .strict();

/** Owner's typed reply. Only within 24 hours of the shop's last message. */
export async function sendReply(actorId: string, input: unknown) {
  const { phone, text } = replyInput.parse(input);
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(actor?.active, "Unauthorised", 401);
  check(actor.role === "OWNER", "Only the owner can reply", 403);
  const status = messagingStatus();
  check(!status.problem, "WhatsApp is not connected yet", 503);
  const [last] = await db.$queryRaw<
    { sentAt: Date; customerId: string | null }[]
  >`
    SELECT "sentAt","customerId" FROM "WhatsAppMessage" WHERE phone=${phone} AND direction='IN' ORDER BY "sentAt" DESC LIMIT 1`;
  check(last, "This number has not messaged you", 404);
  check(
    withinWindow(last.sentAt),
    "More than 24 hours since the shop's last message. WhatsApp only allows receipts and reminders now; you can call them instead.",
    422,
  );
  const [optedOut] = await db.$queryRaw<{ id: string }[]>`
    SELECT "customerId" AS id FROM "CurrentMessagingConsent" WHERE phone=${phone} AND status='OPTED_OUT' LIMIT 1`;
  check(!optedOut, "This shop asked to stop WhatsApp messages", 422);
  check(
    allow("whatsapp:reply:" + actorId, 20) &&
      allow("whatsapp:send", sendsPerMinute()),
    "Too many messages; wait a minute",
    429,
  );
  let messageId: string;
  try {
    ({ messageId } = await messagingProvider().sendText(phone, text));
  } catch (e) {
    throw new TradingError(
      e instanceof MessagingError
        ? "WhatsApp did not accept the message: " + e.message
        : "Could not reach WhatsApp; try again",
      502,
    );
  }
  const id = randomUUID();
  await db.whatsAppMessage.create({
    data: {
      id,
      direction: "OUT",
      customerId: last.customerId,
      phone,
      providerMessageId: messageId,
      type: "text",
      body: text,
      sentBy: actorId,
      sentAt: new Date(),
    },
  });
  // Replying also means the owner has seen the chat.
  await markThreadRead(phone, actorId);
  return { id };
}

/** A customer's photo / voice note / document, for the owner only. */
export async function inboxMedia(actorId: string, messageId: string) {
  const actor = await db.user.findUnique({ where: { id: actorId } });
  check(actor?.active && actor.role === "OWNER", "Not allowed", 403);
  const m = await db.whatsAppMessage.findUnique({ where: { id: messageId } });
  check(m?.mediaId && m.direction === "IN", "Not found", 404);
  check(!messagingStatus().problem, "WhatsApp is not connected", 503);
  const file = await messagingProvider().fetchMedia(m.mediaId);
  // Only show safe, viewable kinds inline; anything else downloads.
  const safe =
    /^(image\/(jpeg|png|webp)|audio\/(ogg|mpeg|mp4|aac|amr)|video\/(mp4|3gpp)|application\/pdf)(;.*)?$/.test(
      file.mimeType,
    );
  return {
    bytes: file.bytes,
    mimeType: safe ? file.mimeType.split(";")[0] : "application/octet-stream",
    inline: safe,
  };
}
