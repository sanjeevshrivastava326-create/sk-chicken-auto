import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "../../src/lib/db";
import { initFixture, owner, driver } from "../helpers/historical";
import { metaSign } from "../../src/lib/integrations/whatsapp/provider";
import { receiveWhatsAppWebhook } from "../../src/lib/integrations/whatsapp/service";
import {
  inboxMedia,
  listThreads,
  markThreadRead,
  sendReply,
  threadFor,
  unreadWhatsApp,
} from "../../src/lib/integrations/whatsapp/inbox";

// Mock WhatsApp provider only: nothing reaches Meta or a real phone.
const appSecret = "test-only-app-secret-" + randomUUID();
process.env.WHATSAPP_PROVIDER = "mock";
process.env.WHATSAPP_APP_SECRET = appSecret;
process.env.WHATSAPP_VERIFY_TOKEN = "test-only-verify-token-123";
delete process.env.WHATSAPP_PHONE_NUMBER_ID;
beforeAll(initFixture);
afterAll(() => db.$disconnect());

const phone = () =>
  "91" + String(7000000000 + Math.floor(Math.random() * 2999999999));
async function incoming(
  from: string,
  message: Record<string, unknown>,
  at = Date.now(),
) {
  const raw = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "waba",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: "mock-phone-number" },
              messages: [
                {
                  from,
                  id: "wamid.in" + randomUUID(),
                  timestamp: String(Math.floor(at / 1000)),
                  ...message,
                },
              ],
            },
          },
        ],
      },
    ],
  });
  return receiveWhatsAppWebhook(raw, metaSign(raw, appSecret));
}

it("WA-IN1 a shop's text and photo arrive unread; opening the chat marks them read", async () => {
  const p = phone();
  const before = await unreadWhatsApp();
  await incoming(p, { type: "text", text: { body: "Kal 10 kg zyada bhejna" } });
  await incoming(p, {
    type: "image",
    image: { id: "media-123", mime_type: "image/jpeg", caption: "" },
  });
  expect((await unreadWhatsApp()) - before).toBe(2);
  const thread = (await listThreads()).find((t) => t.phone === p)!;
  expect(thread).toMatchObject({
    unread: 2,
    canReply: true,
    lastDirection: "IN",
  });
  const t = await threadFor(p);
  expect(t.messages.map((m) => m.text)).toEqual([
    "Kal 10 kg zyada bhejna",
    "📷 Photo",
  ]);
  expect(t.messages[1]).toMatchObject({
    hasMedia: true,
    mimeType: "image/jpeg",
  });
  // The owner can open the photo; nobody else can.
  const media = await inboxMedia(owner, t.messages[1].id);
  expect(media.inline).toBe(true);
  await expect(inboxMedia(driver, t.messages[1].id)).rejects.toMatchObject({
    status: 403,
  });
  await markThreadRead(p, owner);
  expect((await listThreads()).find((x) => x.phone === p)!.unread).toBe(0);
});

it("WA-IN2 the owner replies within 24 hours; the reply is stored and marks the chat read", async () => {
  const p = phone();
  await incoming(p, { type: "text", text: { body: "Rate kya hai aaj?" } });
  const r = await sendReply(owner, { phone: p, text: "Aaj ₹180 per kg" });
  expect(r.id).toBeTruthy();
  const t = await threadFor(p);
  expect(t.messages.at(-1)).toMatchObject({
    direction: "OUT",
    text: "Aaj ₹180 per kg",
    automatic: false,
  });
  expect(t.messages.at(-1)!.sentBy).toBeTruthy();
  expect((await listThreads()).find((x) => x.phone === p)!.unread).toBe(0);
});

it("WA-IN3 no free-text reply after 24 hours, to unknown numbers, or by non-owners", async () => {
  const p = phone();
  await incoming(
    p,
    { type: "text", text: { body: "old message" } },
    Date.now() - 25 * 3600_000,
  );
  await expect(
    sendReply(owner, { phone: p, text: "late reply" }),
  ).rejects.toMatchObject({
    status: 422,
  });
  expect((await threadFor(p)).canReply).toBe(false);
  await expect(
    sendReply(owner, { phone: phone(), text: "hello" }),
  ).rejects.toMatchObject({
    status: 404,
  });
  const q = phone();
  await incoming(q, { type: "text", text: { body: "hi" } });
  await expect(
    sendReply(driver, { phone: q, text: "hi" }),
  ).rejects.toMatchObject({
    status: 403,
  });
  await expect(sendReply(owner, { phone: q, text: "   " })).rejects.toThrow();
});

it("WA-IN4 a voice note keeps only Meta's media id and shows as a voice note", async () => {
  const p = phone();
  await incoming(p, {
    type: "audio",
    audio: { id: "media-voice", mime_type: "audio/ogg; codecs=opus" },
  });
  const [m] = (await threadFor(p)).messages;
  expect(m).toMatchObject({
    text: "🎤 Voice note",
    hasMedia: true,
    type: "audio",
  });
  const row = await db.whatsAppMessage.findUniqueOrThrow({
    where: { id: m.id },
  });
  expect(row.mediaId).toBe("media-voice");
});
