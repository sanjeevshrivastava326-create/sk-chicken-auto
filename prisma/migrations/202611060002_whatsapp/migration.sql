BEGIN;
-- Phase 4B: WhatsApp Business Cloud API notifications. Messaging is fully
-- separate from posting: business transactions only insert an outbox row.

CREATE TABLE "WhatsAppTemplate"(
 id text PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('ORDER_CONFIRMATION','INVOICE_NOTIFICATION','PAYMENT_CONFIRMATION','OUTSTANDING_REMINDER','DELIVERY_NOTIFICATION','CUSTOMER_STATEMENT','PAYMENT_LINK')),
 version integer NOT NULL CHECK(version>=1),
 name text NOT NULL CHECK(name ~ '^[a-z0-9_]{1,512}$'),
 language text NOT NULL CHECK(language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
 category text NOT NULL CHECK(category='UTILITY'),
 variables jsonb NOT NULL CHECK(jsonb_typeof(variables)='array' AND jsonb_array_length(variables) BETWEEN 0 AND 10),
 "documentHeader" boolean NOT NULL DEFAULT false,
 approval text NOT NULL CHECK(approval IN ('APPROVED','PENDING','REJECTED','PAUSED','DISABLED')),
 active boolean NOT NULL,
 "actorId" text NOT NULL REFERENCES "User"(id),
 evidence text NOT NULL CHECK(length(trim(evidence))>=5),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(kind,version)
);
CREATE VIEW "CurrentWhatsAppTemplate" AS SELECT t.* FROM "WhatsAppTemplate" t WHERE t.version=(SELECT max(version) FROM "WhatsAppTemplate" x WHERE x.kind=t.kind);

CREATE TABLE "MessagingConsent"(
 id text PRIMARY KEY,
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 status text NOT NULL CHECK(status IN ('OPTED_IN','OPTED_OUT')),
 phone text NOT NULL CHECK(phone ~ '^[1-9][0-9]{7,14}$'),
 "disabledKinds" jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof("disabledKinds")='array'),
 source text NOT NULL CHECK(source IN ('STAFF','INBOUND')),
 "actorId" text REFERENCES "User"(id),
 evidence text NOT NULL CHECK(length(trim(evidence))>=5),
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 CHECK((source='STAFF')=("actorId" IS NOT NULL))
);
CREATE INDEX "MessagingConsent_customer_idx" ON "MessagingConsent"("customerId","createdAt");
CREATE INDEX "MessagingConsent_phone_idx" ON "MessagingConsent"(phone);
CREATE VIEW "CurrentMessagingConsent" AS SELECT DISTINCT ON ("customerId") * FROM "MessagingConsent" ORDER BY "customerId","createdAt" DESC,id DESC;

CREATE TABLE "NotificationOutbox"(
 id text PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('ORDER_CONFIRMATION','INVOICE_NOTIFICATION','PAYMENT_CONFIRMATION','OUTSTANDING_REMINDER','DELIVERY_NOTIFICATION','CUSTOMER_STATEMENT','PAYMENT_LINK')),
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 "sourceType" text NOT NULL CHECK(length("sourceType") BETWEEN 2 AND 40),
 "sourceId" text NOT NULL CHECK(length("sourceId") BETWEEN 1 AND 120),
 "dedupeKey" text NOT NULL UNIQUE CHECK(length("dedupeKey") BETWEEN 5 AND 200),
 "requestedBy" text REFERENCES "User"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX "NotificationOutbox_customer_idx" ON "NotificationOutbox"("customerId","createdAt");

CREATE TABLE "NotificationAttempt"(
 id text PRIMARY KEY,
 "outboxId" text NOT NULL REFERENCES "NotificationOutbox"(id),
 attempt integer NOT NULL CHECK(attempt>=1),
 outcome text NOT NULL CHECK(outcome IN ('SENDING','SENT','RETRY','FAILED','SKIPPED','DEAD','UNKNOWN')),
 "templateId" text REFERENCES "WhatsAppTemplate"(id),
 phone text,
 variables jsonb,
 "providerMessageId" text UNIQUE,
 "errorCode" text,
 detail text NOT NULL CHECK(length(detail)<=500),
 "nextAttemptAt" timestamp(3),
 "actorId" text REFERENCES "User"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE("outboxId",attempt),
 CHECK(outcome<>'SENT' OR ("providerMessageId" IS NOT NULL AND "templateId" IS NOT NULL AND phone IS NOT NULL))
);
-- A message is never sent without the customer's current opt-in to that phone
-- and an approved, active UTILITY template of the same kind.
CREATE FUNCTION notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; c record; t record;
BEGIN
 -- Checked when a send is claimed; a later opt-out must not hide a message already sent.
 IF NEW.outcome<>'SENDING' THEN RETURN NEW; END IF;
 SELECT * INTO o FROM "NotificationOutbox" WHERE id=NEW."outboxId";
 SELECT * INTO c FROM "CurrentMessagingConsent" WHERE "customerId"=o."customerId";
 SELECT * INTO t FROM "WhatsAppTemplate" WHERE id=NEW."templateId";
 IF c.id IS NULL OR c.status<>'OPTED_IN' OR c.phone<>NEW.phone OR c."disabledKinds" ? o.kind THEN RAISE EXCEPTION 'Customer has not opted in to this WhatsApp message'; END IF;
 IF t.id IS NULL OR t.kind<>o.kind OR t.approval<>'APPROVED' OR NOT t.active OR t.version<>(SELECT max(version) FROM "WhatsAppTemplate" WHERE kind=t.kind) THEN RAISE EXCEPTION 'Approved current template required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notification_consent BEFORE INSERT ON "NotificationAttempt" FOR EACH ROW EXECUTE FUNCTION notification_guard();
CREATE FUNCTION template_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role='OWNER') THEN RAISE EXCEPTION 'Owner template configuration required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER template_owner BEFORE INSERT ON "WhatsAppTemplate" FOR EACH ROW EXECUTE FUNCTION template_owner();
CREATE FUNCTION consent_actor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."actorId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role IN ('OWNER','ACCOUNTANT','SALES') AND id<>'system-payment-gateway') THEN RAISE EXCEPTION 'Authorised staff required to record consent'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER consent_actor BEFORE INSERT ON "MessagingConsent" FOR EACH ROW EXECUTE FUNCTION consent_actor();

-- Inbound webhook store and conversation history.
CREATE TABLE "WhatsAppWebhook"(
 id text PRIMARY KEY,
 "bodyHash" text NOT NULL UNIQUE CHECK("bodyHash" ~ '^[0-9a-f]{64}$'),
 items integer NOT NULL CHECK(items>=0),
 "receivedAt" timestamp(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE "WhatsAppMessage"(
 id text PRIMARY KEY,
 direction text NOT NULL CHECK(direction IN ('IN','OUT')),
 "customerId" text REFERENCES "Customer"(id),
 phone text NOT NULL CHECK(phone ~ '^[0-9]{6,15}$'),
 "providerMessageId" text NOT NULL UNIQUE,
 "outboxId" text REFERENCES "NotificationOutbox"(id),
 type text NOT NULL CHECK(length(type) BETWEEN 2 AND 40),
 body text NOT NULL CHECK(length(body)<=4096),
 "matchNote" text NOT NULL DEFAULT '',
 "sentAt" timestamp(3) NOT NULL,
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 CHECK((direction='OUT')=("outboxId" IS NOT NULL))
);
CREATE INDEX "WhatsAppMessage_customer_idx" ON "WhatsAppMessage"("customerId","sentAt");
CREATE INDEX "WhatsAppMessage_phone_idx" ON "WhatsAppMessage"(phone,"sentAt");
CREATE TABLE "WhatsAppMessageStatus"(
 id text PRIMARY KEY,
 "providerMessageId" text NOT NULL,
 status text NOT NULL CHECK(status IN ('sent','delivered','read','played','failed')),
 "errorCode" text,
 detail text NOT NULL DEFAULT '' CHECK(length(detail)<=300),
 "statusAt" timestamp(3) NOT NULL,
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE("providerMessageId",status)
);

CREATE VIEW "NotificationState" AS
SELECT o.*,COALESCE(a.outcome,'QUEUED') AS status,COALESCE(a.attempt,0) AS attempts,a.detail,a."errorCode",a."nextAttemptAt",a."providerMessageId",a."createdAt" AS "lastAttemptAt",
 (SELECT s.status FROM "WhatsAppMessageStatus" s WHERE s."providerMessageId"=a."providerMessageId" ORDER BY CASE s.status WHEN 'failed' THEN 5 WHEN 'read' THEN 4 WHEN 'played' THEN 4 WHEN 'delivered' THEN 3 ELSE 2 END DESC LIMIT 1) AS delivery
FROM "NotificationOutbox" o LEFT JOIN LATERAL (SELECT * FROM "NotificationAttempt" x WHERE x."outboxId"=o.id ORDER BY attempt DESC LIMIT 1) a ON true;

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['WhatsAppTemplate','MessagingConsent','NotificationOutbox','NotificationAttempt','WhatsAppWebhook','WhatsAppMessage','WhatsAppMessageStatus'] LOOP EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t); END LOOP; END $$;

GRANT SELECT,INSERT ON "WhatsAppTemplate","MessagingConsent","NotificationOutbox","NotificationAttempt","WhatsAppWebhook","WhatsAppMessage","WhatsAppMessageStatus" TO skchicken_runtime;
GRANT SELECT ON "CurrentWhatsAppTemplate","CurrentMessagingConsent","NotificationState" TO skchicken_runtime;
COMMIT;
