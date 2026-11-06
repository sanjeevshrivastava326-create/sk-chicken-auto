BEGIN;
-- Phase 4A: payment gateway integration on the existing Phase 3B ledger.
-- Provider-captured funds sit in GATEWAY_CLEARING until an independently
-- reconciled provider settlement moves the net amount to BANK and the fee to
-- GATEWAY_FEES. Customer receivables still fall only through allocations.

INSERT INTO "LedgerAccount"(code,name,type) VALUES
 ('GATEWAY_CLEARING','Gateway funds captured, awaiting provider settlement','ASSET'),
 ('GATEWAY_FEES','Payment gateway fees including GST (provisional policy)','EXPENSE');

-- Dedicated non-login identity that records provider-verified events. It has
-- no Account row, so it cannot sign in; it is the independent verifier for
-- gateway captures and allocations.
INSERT INTO "User"(id,name,email,"emailVerified",role,active,"createdAt","updatedAt")
VALUES ('system-payment-gateway','Payment gateway (system)','payment-gateway@system.skchicken.invalid',false,'ACCOUNTANT',true,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
CREATE FUNCTION gateway_system_user() RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT 'system-payment-gateway'::text $$;
CREATE FUNCTION block_system_login() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."userId"=gateway_system_user() THEN RAISE EXCEPTION 'System gateway identity cannot hold credentials or sessions'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER system_no_account BEFORE INSERT OR UPDATE ON "Account" FOR EACH ROW EXECUTE FUNCTION block_system_login();
CREATE TRIGGER system_no_session BEFORE INSERT OR UPDATE ON "Session" FOR EACH ROW EXECUTE FUNCTION block_system_login();

ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_kind_check";
ALTER TABLE "JournalEntry" ADD CONSTRAINT "JournalEntry_kind_check" CHECK(kind IN ('INVOICE','CREDIT','PURCHASE','OPENING','REVERSAL','PAYMENT','ALLOCATION','REFUND','HANDOVER','DEPOSIT_SUBMIT','DEPOSIT_VERIFY','EXPENSE','REIMBURSEMENT','SUPPLIER_PAY','CASH_ADJUST','GATEWAY_SETTLE'));

-- Gateway refunds draw on gateway funds, so they carry neither custodian nor bank.
ALTER TABLE "PaymentRefund" DROP CONSTRAINT "PaymentRefund_check";
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_source_check" CHECK(NOT ("custodianId" IS NOT NULL AND "bankAccountId" IS NOT NULL));

CREATE TABLE "PaymentLink"(
 id text PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('mock','razorpay')),
 mode text NOT NULL CHECK(mode IN ('mock','test','live')),
 "providerLinkId" text NOT NULL,
 "referenceId" text NOT NULL UNIQUE CHECK(length("referenceId") BETWEEN 3 AND 40),
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 "invoiceId" text REFERENCES "Invoice"(id),
 amount numeric(18,2) NOT NULL CHECK(amount>=1),
 currency text NOT NULL CHECK(currency='INR'),
 "acceptPartial" boolean NOT NULL,
 "minPartial" numeric(18,2),
 "expiresAt" timestamp(3) NOT NULL,
 "shortUrl" text NOT NULL CHECK("shortUrl" ~ '^https://'),
 description text NOT NULL CHECK(length(trim(description)) BETWEEN 3 AND 2048),
 "creatorId" text NOT NULL REFERENCES "User"(id),
 "bankAccountId" text NOT NULL REFERENCES "BankAccount"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,"providerLinkId"),
 CHECK(("minPartial" IS NULL)=(NOT "acceptPartial")),
 CHECK("minPartial" IS NULL OR ("minPartial">=1 AND "minPartial"<=amount))
);
CREATE INDEX "PaymentLink_customer_idx" ON "PaymentLink"("customerId","createdAt");
CREATE INDEX "PaymentLink_invoice_idx" ON "PaymentLink"("invoiceId");

CREATE TABLE "PaymentLinkEvent"(
 id text PRIMARY KEY,
 "linkId" text NOT NULL REFERENCES "PaymentLink"(id),
 status text NOT NULL CHECK(status IN ('CREATED','PARTIALLY_PAID','PAID','EXPIRED','CANCELLED','CANCEL_REQUESTED','PAYMENT_FAILED')),
 source text NOT NULL CHECK(source IN ('API','WEBHOOK','STAFF')),
 "providerEventId" text,
 "actorId" text NOT NULL REFERENCES "User"(id),
 detail text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX "PaymentLinkEvent_link_idx" ON "PaymentLinkEvent"("linkId","createdAt");

-- Every received, signature-verified provider event, stored before acknowledgement.
CREATE TABLE "GatewayEvent"(
 id text PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('mock','razorpay')),
 "eventId" text NOT NULL CHECK(length("eventId") BETWEEN 3 AND 200),
 "eventType" text NOT NULL CHECK(length("eventType") BETWEEN 3 AND 100),
 "bodyHash" text NOT NULL CHECK("bodyHash" ~ '^[0-9a-f]{64}$'),
 payload jsonb NOT NULL,
 "providerCreatedAt" timestamp(3),
 "receivedAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(provider,"eventId")
);
CREATE TABLE "GatewayEventAttempt"(
 id text PRIMARY KEY,
 "eventId" text NOT NULL REFERENCES "GatewayEvent"(id),
 attempt integer NOT NULL CHECK(attempt>=1),
 outcome text NOT NULL CHECK(outcome IN ('PROCESSED','IGNORED','FAILED','DEAD')),
 detail text NOT NULL CHECK(length(detail)<=500),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "nextAttemptAt" timestamp(3),
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp(),
 UNIQUE("eventId",attempt)
);

CREATE TABLE "GatewayPayment"(
 id text PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('mock','razorpay')),
 "providerPaymentId" text NOT NULL,
 "linkId" text NOT NULL REFERENCES "PaymentLink"(id),
 "paymentId" text NOT NULL UNIQUE REFERENCES "Payment"(id),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 fee numeric(18,2) NOT NULL CHECK(fee>=0),
 tax numeric(18,2) NOT NULL CHECK(tax>=0 AND tax<=fee),
 method text NOT NULL CHECK(length(method) BETWEEN 2 AND 40),
 "capturedAt" timestamp(3) NOT NULL,
 "eventId" text NOT NULL REFERENCES "GatewayEvent"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,"providerPaymentId"),
 CHECK(fee<amount)
);

CREATE TABLE "GatewayRefund"(
 id text PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('mock','razorpay')),
 "providerRefundId" text NOT NULL,
 "gatewayPaymentId" text NOT NULL REFERENCES "GatewayPayment"(id),
 "paymentRefundId" text NOT NULL UNIQUE REFERENCES "PaymentRefund"(id),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 "requestKey" text NOT NULL UNIQUE,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,"providerRefundId")
);
CREATE TABLE "GatewayRefundEvent"(
 id text PRIMARY KEY,
 "refundId" text NOT NULL REFERENCES "GatewayRefund"(id),
 status text NOT NULL CHECK(status IN ('PENDING','PROCESSED','FAILED')),
 source text NOT NULL CHECK(source IN ('API','WEBHOOK')),
 "providerEventId" text,
 "createdAt" timestamp(3) NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE "GatewaySettlement"(
 id text PRIMARY KEY,
 provider text NOT NULL CHECK(provider IN ('mock','razorpay')),
 "providerSettlementId" text NOT NULL,
 utr text,
 date text NOT NULL CHECK(date ~ '^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 "bankAccountId" text NOT NULL REFERENCES "BankAccount"(id),
 payments numeric(18,2) NOT NULL CHECK(payments>=0),
 refunds numeric(18,2) NOT NULL CHECK(refunds>=0),
 fees numeric(18,2) NOT NULL CHECK(fees>=0),
 tax numeric(18,2) NOT NULL CHECK(tax>=0 AND tax<=fees),
 net numeric(18,2) NOT NULL CHECK(net>0),
 "actorId" text NOT NULL REFERENCES "User"(id),
 evidence text NOT NULL CHECK(length(trim(evidence))>=5),
 "journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(provider,"providerSettlementId"),
 CHECK(net=payments-refunds-fees)
);
CREATE TABLE "GatewaySettlementItem"(
 id text PRIMARY KEY,
 "settlementId" text NOT NULL REFERENCES "GatewaySettlement"(id),
 "entityType" text NOT NULL CHECK("entityType" IN ('PAYMENT','REFUND')),
 "providerEntityId" text NOT NULL,
 "gatewayPaymentId" text REFERENCES "GatewayPayment"(id),
 "gatewayRefundId" text REFERENCES "GatewayRefund"(id),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 fee numeric(18,2) NOT NULL CHECK(fee>=0),
 tax numeric(18,2) NOT NULL CHECK(tax>=0),
 UNIQUE("entityType","providerEntityId"),
 CHECK(("entityType"='PAYMENT')=("gatewayPaymentId" IS NOT NULL)),
 CHECK(("entityType"='REFUND')=("gatewayRefundId" IS NOT NULL))
);

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PaymentLink','PaymentLinkEvent','GatewayEvent','GatewayEventAttempt','GatewayPayment','GatewayRefund','GatewayRefundEvent','GatewaySettlement','GatewaySettlementItem'] LOOP EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t); END LOOP; END $$;
CREATE TRIGGER closed_period BEFORE INSERT ON "GatewaySettlement" FOR EACH ROW EXECUTE FUNCTION closed_day_guard();

-- Current link status: a provider PAID outcome is terminal; otherwise the latest
-- terminal event or the latest event wins. Amount paid comes from posted captures.
CREATE VIEW "PaymentLinkState" AS
SELECT l.*,
 CASE WHEN EXISTS(SELECT 1 FROM "PaymentLinkEvent" e WHERE e."linkId"=l.id AND e.status='PAID') THEN 'PAID'
  ELSE COALESCE((SELECT e.status FROM "PaymentLinkEvent" e WHERE e."linkId"=l.id AND e.status IN ('EXPIRED','CANCELLED') ORDER BY e."createdAt" DESC LIMIT 1),
   CASE WHEN EXISTS(SELECT 1 FROM "GatewayPayment" g WHERE g."linkId"=l.id) THEN 'PARTIALLY_PAID' ELSE 'CREATED' END) END AS status,
 COALESCE((SELECT sum(g.amount) FROM "GatewayPayment" g WHERE g."linkId"=l.id),0) AS paid
FROM "PaymentLink" l;

CREATE VIEW "GatewayEventState" AS
SELECT e.id,e.provider,e."eventId",e."eventType",e."receivedAt",e."providerCreatedAt",
 COALESCE(a.outcome,'RECEIVED') AS status,COALESCE(a.attempt,0) AS attempts,a.detail,a."nextAttemptAt",a."createdAt" AS "lastAttemptAt"
FROM "GatewayEvent" e LEFT JOIN LATERAL (SELECT * FROM "GatewayEventAttempt" x WHERE x."eventId"=e.id ORDER BY attempt DESC LIMIT 1) a ON true;

CREATE VIEW "GatewayRefundState" AS
SELECT r.*,COALESCE((SELECT e.status FROM "GatewayRefundEvent" e WHERE e."refundId"=r.id ORDER BY CASE e.status WHEN 'PENDING' THEN 0 ELSE 1 END DESC,e."createdAt" DESC LIMIT 1),'PENDING') AS status,
 EXISTS(SELECT 1 FROM "JournalEntry" j JOIN "PaymentRefund" p ON p."journalId"=j."reversalOf" WHERE p.id=r."paymentRefundId") AS reversed
FROM "GatewayRefund" r;

CREATE VIEW "GatewayPaymentState" AS
SELECT g.*,p."customerId",p.reference,b.status AS "ledgerStatus",b.allocated,b.refunded,
 EXISTS(SELECT 1 FROM "GatewaySettlementItem" i WHERE i."gatewayPaymentId"=g.id) AS settled,
 (SELECT s."providerSettlementId" FROM "GatewaySettlementItem" i JOIN "GatewaySettlement" s ON s.id=i."settlementId" WHERE i."gatewayPaymentId"=g.id) AS "settlementId"
FROM "GatewayPayment" g JOIN "Payment" p ON p.id=g."paymentId" JOIN "PaymentBalances" b ON b.id=p.id;

-- Payment recipes: identical to Phase 3B for cash/UPI/bank; gateway captures and
-- gateway refunds use GATEWAY_CLEARING instead of a bank account.
CREATE OR REPLACE FUNCTION public.finance_expected_payments(jid text)
 RETURNS TABLE(code text, customer text, supplier text, custodian text, bank text, amount numeric)
 LANGUAGE sql
AS $function$
 WITH j AS (SELECT * FROM "JournalEntry" WHERE id=jid), paid AS(SELECT p.*,d.id FROM j JOIN "PaymentDecision" d ON d.id=j."sourceId" AND d."journalId"=j.id JOIN "Payment" p ON p.id=d."paymentId" WHERE j.kind='PAYMENT' AND d.status='VERIFIED'), alloc AS(SELECT a.*,p."customerId" FROM j JOIN "PaymentAllocation" a ON a.id=j."sourceId" AND a."journalId"=j.id JOIN "Payment" p ON p.id=a."paymentId" WHERE j.kind='ALLOCATION'), refund AS(SELECT r.*,p."customerId" FROM j JOIN "PaymentRefund" r ON r.id=j."sourceId" AND r."journalId"=j.id JOIN "Payment" p ON p.id=r."paymentId" WHERE j.kind='REFUND')
 SELECT e.code,e.customer,e.supplier,NULL,NULL,e.amount FROM finance_expected_lines(jid) e WHERE NOT EXISTS(SELECT 1 FROM j WHERE kind='REVERSAL')
 UNION ALL SELECT l."accountCode",l."customerId",l."supplierId",l."custodianId",l."bankAccountId",l.credit-l.debit FROM j JOIN "JournalLine" l ON l."entryId"=j."reversalOf" WHERE j.kind='REVERSAL'
 UNION ALL SELECT CASE WHEN method='CASH' THEN 'CASH' WHEN method='GATEWAY' THEN 'GATEWAY_CLEARING' ELSE 'BANK' END,NULL,NULL,CASE WHEN method='CASH' THEN "collectorId" END,CASE WHEN method<>'GATEWAY' THEN "bankAccountId" END,amount FROM paid
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,-amount FROM paid
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,amount FROM alloc
 UNION ALL SELECT 'AR',"customerId",NULL,NULL,NULL,-amount FROM alloc
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,amount FROM refund
 UNION ALL SELECT CASE WHEN "custodianId" IS NOT NULL THEN 'CASH' WHEN "bankAccountId" IS NOT NULL THEN 'BANK' ELSE 'GATEWAY_CLEARING' END,NULL,NULL,"custodianId","bankAccountId",-amount FROM refund;
$function$;

CREATE FUNCTION finance_expected_gateway(jid text) RETURNS TABLE(code text, customer text, supplier text, custodian text, bank text, amount numeric, employee text) LANGUAGE sql AS $$
 WITH s AS(SELECT g.* FROM "JournalEntry" j JOIN "GatewaySettlement" g ON g.id=j."sourceId" AND g."journalId"=j.id WHERE j.id=jid AND j.kind='GATEWAY_SETTLE')
 SELECT 'BANK',NULL,NULL,NULL,"bankAccountId",net,NULL FROM s
 UNION ALL SELECT 'GATEWAY_FEES',NULL,NULL,NULL,NULL,fees,NULL FROM s
 UNION ALL SELECT 'GATEWAY_CLEARING',NULL,NULL,NULL,NULL,refunds-payments,NULL FROM s;
$$;

CREATE OR REPLACE FUNCTION public.finance_expected_postings(jid text)
 RETURNS TABLE(code text, customer text, supplier text, custodian text, bank text, amount numeric, employee text)
 LANGUAGE sql
AS $function$
 SELECT * FROM finance_expected_expenses(jid)
 UNION ALL SELECT 'CASH',NULL,NULL,c."custodianId",NULL,a.amount,NULL FROM "ClosingAdjustment" a JOIN "ClosingCount" c ON c.id=a."countId" WHERE a."journalId"=jid
 UNION ALL SELECT 'CASH_DIFF',NULL,NULL,NULL,NULL,-a.amount,NULL FROM "ClosingAdjustment" a WHERE a."journalId"=jid
 UNION ALL SELECT * FROM finance_expected_gateway(jid);
$function$;

-- Same guard as Phase 3B, except a gateway capture may be verified only by the
-- system identity recording a signature-verified provider event.
CREATE OR REPLACE FUNCTION public.payment_source_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE p record; j record; i record;
BEGIN
 PERFORM finance_lock();
 IF TG_TABLE_NAME='Payment' THEN
  IF NOT can_collect(NEW."collectorId",NEW."customerId") THEN RAISE EXCEPTION 'Customer not assigned or collector unauthorised'; END IF;
  IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future payment date forbidden'; END IF;
  IF NEW.method='CASH' THEN
   IF cash_count(NEW.denominations)<>NEW.amount THEN RAISE EXCEPTION 'Counted cash must equal declared amount'; END IF;
  ELSIF NEW.denominations<>'[]'::jsonb THEN RAISE EXCEPTION 'Digital payment has no cash denominations'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO p FROM "Payment" WHERE id=NEW."paymentId";
 IF TG_TABLE_NAME='PaymentDecision' THEN
  IF p.method='CASH' THEN
   IF NEW.status<>'VERIFIED' OR NEW."actorId"<>p."collectorId" THEN RAISE EXCEPTION 'Counted cash requires collector confirmation'; END IF;
  ELSIF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role IN ('OWNER','ACCOUNTANT')) OR NEW."actorId"=p."collectorId" THEN RAISE EXCEPTION 'Independent accountant or Owner verification required'; END IF;
  IF p.method='GATEWAY' AND NEW.status='VERIFIED' AND NEW."actorId"<>gateway_system_user() THEN RAISE EXCEPTION 'Gateway payments are verified only by signed provider events'; END IF;
  IF NEW.status='REJECTED' THEN RETURN NEW; END IF;
 END IF;
 SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
 IF NOT FOUND OR j."sourceId"<>NEW.id OR j.date<p.date THEN RAISE EXCEPTION 'Matching dated payment source journal required'; END IF;
 IF TG_TABLE_NAME='PaymentDecision' THEN
  IF j.kind<>'PAYMENT' OR j."actorId"<>NEW."actorId" THEN RAISE EXCEPTION 'Payment journal actor mismatch'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM "PaymentBalances" b WHERE b.id=p.id AND b.status='VERIFIED') THEN RAISE EXCEPTION 'Verified active payment required'; END IF;
  IF j.date<(SELECT v.date FROM "PaymentDecision" d JOIN "JournalEntry" v ON v.id=d."journalId" WHERE d."paymentId"=p.id) THEN RAISE EXCEPTION 'Cannot predate payment verification'; END IF;
  IF TG_TABLE_NAME='PaymentAllocation' THEN
   IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND active AND (role IN ('OWNER','ACCOUNTANT') OR (id=p."collectorId" AND can_collect(id,p."customerId")))) THEN RAISE EXCEPTION 'Unauthorised allocation'; END IF;
   SELECT * INTO i FROM "InvoiceBalances" WHERE id=NEW."invoiceId";
   IF j.kind<>'ALLOCATION' OR i.status<>'POSTED' OR i.reversed OR i."customerId"<>p."customerId" OR j.date<i.date THEN RAISE EXCEPTION 'Allocation requires active same-customer invoice'; END IF;
  ELSE
   IF j.kind<>'REFUND' OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND role='OWNER' AND active) THEN RAISE EXCEPTION 'Owner-only refund'; END IF;
   IF NEW."custodianId" IS NOT NULL AND cash_count(NEW.denominations)<>NEW.amount THEN RAISE EXCEPTION 'Refund cash count mismatch'; END IF;
   IF NEW."custodianId" IS NULL AND NEW.denominations<>'[]'::jsonb THEN RAISE EXCEPTION 'Bank or gateway refund cannot carry cash'; END IF;
   IF (p.method='GATEWAY')<>(NEW."custodianId" IS NULL AND NEW."bankAccountId" IS NULL) THEN RAISE EXCEPTION 'Gateway payments refund only through the gateway; other payments need cash or bank source'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $function$;

CREATE FUNCTION gateway_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE l record; p record; g record; r record; j record;
BEGIN
 PERFORM finance_lock();
 IF TG_TABLE_NAME='PaymentLink' THEN
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."creatorId" AND active AND role IN ('OWNER','ACCOUNTANT')) OR NEW."creatorId"=gateway_system_user() THEN RAISE EXCEPTION 'Owner or accountant must request payment links'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "Customer" WHERE id=NEW."customerId" AND active) THEN RAISE EXCEPTION 'Active customer required'; END IF;
  IF NEW."invoiceId" IS NOT NULL THEN
   SELECT * INTO r FROM "InvoiceBalances" WHERE id=NEW."invoiceId";
   IF r.id IS NULL OR r.status<>'POSTED' OR r.reversed OR r."customerId"<>NEW."customerId" OR NEW.amount>r.total-r.credited-r.paid THEN RAISE EXCEPTION 'Payment link must not exceed the posted invoice outstanding'; END IF;
  END IF;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='GatewayPayment' THEN
  SELECT * INTO l FROM "PaymentLink" WHERE id=NEW."linkId";
  SELECT * INTO p FROM "Payment" WHERE id=NEW."paymentId";
  IF p.method<>'GATEWAY' OR p.amount<>NEW.amount OR p."customerId"<>l."customerId" OR p."bankAccountId"<>l."bankAccountId" OR p."externalReference"<>upper(NEW."providerPaymentId") OR NEW.provider<>l.provider THEN RAISE EXCEPTION 'Gateway capture must match its payment link and ledger payment'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "GatewayEvent" e WHERE e.id=NEW."eventId" AND e.provider=NEW.provider) THEN RAISE EXCEPTION 'Gateway capture requires a recorded provider event'; END IF;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='GatewayRefund' THEN
  SELECT * INTO g FROM "GatewayPayment" WHERE id=NEW."gatewayPaymentId";
  SELECT * INTO r FROM "PaymentRefund" WHERE id=NEW."paymentRefundId";
  IF r."paymentId"<>g."paymentId" OR r.amount<>NEW.amount OR r."custodianId" IS NOT NULL OR r."bankAccountId" IS NOT NULL OR NEW.provider<>g.provider THEN RAISE EXCEPTION 'Gateway refund must match its ledger refund'; END IF;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='GatewaySettlement' THEN
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role IN ('OWNER','ACCOUNTANT')) OR NEW."actorId"=gateway_system_user() THEN RAISE EXCEPTION 'Owner or accountant must post settlements'; END IF;
  SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
  IF j.id IS NULL OR j.kind<>'GATEWAY_SETTLE' OR j."sourceId"<>NEW.id OR j."actorId"<>NEW."actorId" OR j.date<>NEW.date THEN RAISE EXCEPTION 'Settlement journal mismatch'; END IF;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='GatewaySettlementItem' THEN
  SELECT * INTO l FROM "GatewaySettlement" WHERE id=NEW."settlementId";
  IF NEW."entityType"='PAYMENT' THEN
   SELECT * INTO g FROM "GatewayPayment" WHERE id=NEW."gatewayPaymentId";
   IF g."providerPaymentId"<>NEW."providerEntityId" OR g.amount<>NEW.amount OR g.provider<>l.provider THEN RAISE EXCEPTION 'Settlement payment does not match captured payment'; END IF;
   IF EXISTS(SELECT 1 FROM "PaymentBalances" b WHERE b.id=g."paymentId" AND b.status<>'VERIFIED') THEN RAISE EXCEPTION 'Only verified captures can be settled'; END IF;
  ELSE
   SELECT * INTO r FROM "GatewayRefund" WHERE id=NEW."gatewayRefundId";
   IF r."providerRefundId"<>NEW."providerEntityId" OR r.amount<>NEW.amount OR r.provider<>l.provider THEN RAISE EXCEPTION 'Settlement refund does not match ledger refund'; END IF;
  END IF;
  RETURN NEW;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PaymentLink','GatewayPayment','GatewayRefund','GatewaySettlement','GatewaySettlementItem'] LOOP EXECUTE format('CREATE TRIGGER gateway_source BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION gateway_guard()',t); END LOOP; END $$;

-- Deferred cross-row invariants checked at commit.
CREATE FUNCTION gateway_invariants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(SELECT 1 FROM "Payment" p JOIN "PaymentDecision" d ON d."paymentId"=p.id AND d.status='VERIFIED' WHERE p.method='GATEWAY' AND NOT EXISTS(SELECT 1 FROM "GatewayPayment" g WHERE g."paymentId"=p.id)) THEN RAISE EXCEPTION 'Verified gateway payment requires a provider capture record'; END IF;
 IF EXISTS(SELECT 1 FROM "PaymentRefund" r WHERE r."custodianId" IS NULL AND r."bankAccountId" IS NULL AND NOT EXISTS(SELECT 1 FROM "GatewayRefund" g WHERE g."paymentRefundId"=r.id)) THEN RAISE EXCEPTION 'Gateway refund requires a provider refund record'; END IF;
 IF EXISTS(SELECT 1 FROM "GatewaySettlement" s WHERE s.payments<>COALESCE((SELECT sum(amount) FROM "GatewaySettlementItem" i WHERE i."settlementId"=s.id AND i."entityType"='PAYMENT'),0) OR s.refunds<>COALESCE((SELECT sum(amount) FROM "GatewaySettlementItem" i WHERE i."settlementId"=s.id AND i."entityType"='REFUND'),0) OR s.fees<>COALESCE((SELECT sum(fee) FROM "GatewaySettlementItem" i WHERE i."settlementId"=s.id),0) OR s.tax<>COALESCE((SELECT sum(tax) FROM "GatewaySettlementItem" i WHERE i."settlementId"=s.id),0)) THEN RAISE EXCEPTION 'Settlement totals must equal its reconciled items'; END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PaymentDecision','PaymentRefund','GatewayPayment','GatewayRefund','GatewaySettlement','GatewaySettlementItem'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER gateway_integrity AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gateway_invariants()',t); END LOOP; END $$;
CREATE CONSTRAINT TRIGGER settlement_balanced AFTER INSERT ON "GatewaySettlement" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();

GRANT SELECT,INSERT ON "PaymentLink","PaymentLinkEvent","GatewayEvent","GatewayEventAttempt","GatewayPayment","GatewayRefund","GatewayRefundEvent","GatewaySettlement","GatewaySettlementItem" TO skchicken_runtime;
GRANT SELECT ON "PaymentLinkState","GatewayEventState","GatewayRefundState","GatewayPaymentState" TO skchicken_runtime;
COMMIT;
