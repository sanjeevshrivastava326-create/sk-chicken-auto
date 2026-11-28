BEGIN;
-- WhatsApp inbox: shop photos / voice notes (Meta media reference only),
-- read tracking for incoming messages, and the owner's typed replies
-- (outgoing messages sent by a person rather than from the outbox).

ALTER TABLE "WhatsAppMessage"
  ADD COLUMN "sentBy" text REFERENCES "User"(id),
  ADD COLUMN "mediaId" text CHECK("mediaId" IS NULL OR length("mediaId") BETWEEN 1 AND 200),
  ADD COLUMN "mimeType" text CHECK("mimeType" IS NULL OR length("mimeType") BETWEEN 3 AND 100),
  ADD COLUMN "readAt" timestamp(3);

ALTER TABLE "WhatsAppMessage" DROP CONSTRAINT "WhatsAppMessage_check";
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_check"
  CHECK((direction='OUT') = ("outboxId" IS NOT NULL OR "sentBy" IS NOT NULL));
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_one_sender_check"
  CHECK("outboxId" IS NULL OR "sentBy" IS NULL);
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_read_check"
  CHECK("readAt" IS NULL OR direction='IN');
CREATE INDEX "WhatsAppMessage_unread_idx" ON "WhatsAppMessage"(phone) WHERE direction='IN' AND "readAt" IS NULL;

GRANT UPDATE("readAt") ON "WhatsAppMessage" TO skchicken_runtime;
COMMIT;
