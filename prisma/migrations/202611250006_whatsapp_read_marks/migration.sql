BEGIN;
-- WhatsApp messages are append-only (immutable_history trigger), so "read"
-- is recorded separately: each time the owner opens a chat, one row says
-- everything from that number up to this moment has been seen.
ALTER TABLE "WhatsAppMessage" DROP CONSTRAINT "WhatsAppMessage_read_check";
DROP INDEX "WhatsAppMessage_unread_idx";
ALTER TABLE "WhatsAppMessage" DROP COLUMN "readAt";

CREATE TABLE "WhatsAppReadMark"(
 id text PRIMARY KEY,
 phone text NOT NULL CHECK(phone ~ '^[0-9]{6,15}$'),
 "readUpTo" timestamp(3) NOT NULL,
 "actorId" text NOT NULL REFERENCES "User"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX "WhatsAppReadMark_phone_idx" ON "WhatsAppReadMark"(phone,"readUpTo" DESC);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON "WhatsAppReadMark" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
GRANT SELECT,INSERT ON "WhatsAppReadMark" TO skchicken_runtime;
COMMIT;
