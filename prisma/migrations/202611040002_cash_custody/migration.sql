BEGIN;
CREATE TABLE "CashTransfer"(id text PRIMARY KEY,kind text NOT NULL CHECK(kind IN ('HANDOVER','DEPOSIT')),"fromId" text NOT NULL REFERENCES "User"(id),"toId" text REFERENCES "User"(id),"bankAccountId" text REFERENCES "BankAccount"(id),expected numeric(18,2) NOT NULL CHECK(expected>0),declared numeric(18,2) NOT NULL CHECK(declared>=0),denominations jsonb NOT NULL,date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),reference text NOT NULL UNIQUE,reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"journalId" text UNIQUE REFERENCES "JournalEntry"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK((kind='HANDOVER' AND "toId" IS NOT NULL AND "toId"<>"fromId" AND "bankAccountId" IS NULL AND "journalId" IS NULL) OR (kind='DEPOSIT' AND "toId" IS NULL AND "bankAccountId" IS NOT NULL AND "journalId" IS NOT NULL)));
CREATE INDEX "CashTransfer_fromId_createdAt_idx" ON "CashTransfer"("fromId","createdAt");
CREATE TABLE "CashReview"(id text PRIMARY KEY,"transferId" text NOT NULL REFERENCES "CashTransfer"(id),sequence integer NOT NULL CHECK(sequence>0),decision text NOT NULL CHECK(decision IN ('COUNT','APPROVE','REJECT','CANCEL')),status text NOT NULL CHECK(status IN ('VERIFIED','DISCREPANCY','REJECTED','CANCELLED')),counted numeric(18,2) CHECK(counted>=0),denominations jsonb NOT NULL,"actorId" text NOT NULL REFERENCES "User"(id),reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"journalId" text UNIQUE REFERENCES "JournalEntry"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("transferId",sequence),CHECK((status='VERIFIED')=("journalId" IS NOT NULL)));
CREATE TRIGGER cash_transfer_immutable BEFORE UPDATE OR DELETE ON "CashTransfer" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE TRIGGER cash_review_immutable BEFORE UPDATE OR DELETE ON "CashReview" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();
CREATE VIEW "CashTransferState" AS SELECT t.*,COALESCE(r.sequence,0) sequence,CASE WHEN EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf" IN (t."journalId",r."journalId")) THEN 'REVERSED' ELSE COALESCE(r.status,'SUBMITTED') END status,r.counted,r."journalId" AS "verificationJournalId" FROM "CashTransfer" t LEFT JOIN LATERAL(SELECT * FROM "CashReview" WHERE "transferId"=t.id ORDER BY sequence DESC LIMIT 1) r ON true;
CREATE FUNCTION cash_available(actor text) RETURNS numeric LANGUAGE sql AS $$ SELECT COALESCE((SELECT sum(debit-credit) FROM "JournalLine" WHERE "custodianId"=actor),0)-COALESCE((SELECT sum(expected) FROM "CashTransferState" WHERE "fromId"=actor AND kind='HANDOVER' AND status IN ('SUBMITTED','DISCREPANCY')),0) $$;
CREATE FUNCTION cash_transfer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE role_name text; j record;
BEGIN
 PERFORM finance_lock();SELECT role INTO role_name FROM "User" WHERE id=NEW."fromId" AND active;
 IF role_name IS NULL THEN RAISE EXCEPTION 'Active cash custodian required'; END IF;
 IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future cash transfer date forbidden'; END IF;
 IF cash_count(NEW.denominations)<>NEW.declared THEN RAISE EXCEPTION 'Declared cash and notes differ'; END IF;
 IF NEW.kind='HANDOVER' THEN
  IF EXISTS(SELECT 1 FROM "CashTransferState" WHERE "fromId"=NEW."fromId" AND kind='HANDOVER' AND status IN ('SUBMITTED','DISCREPANCY')) THEN RAISE EXCEPTION 'Pending handover already reserves custody'; END IF;
  IF NEW.expected<>cash_available(NEW."fromId") THEN RAISE EXCEPTION 'Expected handover must equal available custody'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."toId" AND active AND role IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Accountant or Owner recipient required'; END IF;
 ELSE
  IF role_name NOT IN ('OWNER','ACCOUNTANT') OR NEW.expected<>NEW.declared OR NEW.expected>cash_available(NEW."fromId") THEN RAISE EXCEPTION 'Authorised deposit requires available counted cash'; END IF;
  SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
  IF j.kind<>'DEPOSIT_SUBMIT' OR j."sourceId"<>NEW.id OR j."actorId"<>NEW."fromId" OR j.date<>NEW.date THEN RAISE EXCEPTION 'Matching deposit journal required'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cash_transfer_source BEFORE INSERT ON "CashTransfer" FOR EACH ROW EXECUTE FUNCTION cash_transfer_guard();
CREATE FUNCTION cash_review_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t record; prior record; actor_role text; j record;
BEGIN
 PERFORM finance_lock();SELECT * INTO t FROM "CashTransferState" WHERE id=NEW."transferId";
 SELECT role INTO actor_role FROM "User" WHERE id=NEW."actorId" AND active;
 IF NOT FOUND OR t.id IS NULL OR NEW.sequence<>t.sequence+1 OR t.status NOT IN ('SUBMITTED','DISCREPANCY') THEN RAISE EXCEPTION 'Stale or terminal cash review'; END IF;
 IF NEW.decision='CANCEL' THEN
  IF t.kind<>'HANDOVER' OR t.status<>'SUBMITTED' OR NEW."actorId"<>t."fromId" THEN RAISE EXCEPTION 'Only uncounted own handover may be cancelled'; END IF;
  NEW.status:='CANCELLED';NEW.counted:=NULL;
 ELSIF NEW.decision='COUNT' THEN
  IF t.status<>'SUBMITTED' OR actor_role NOT IN ('OWNER','ACCOUNTANT') OR NEW."actorId"=t."fromId" OR (t.kind='HANDOVER' AND NEW."actorId"<>t."toId") OR NEW.counted IS NULL THEN RAISE EXCEPTION 'Independent designated verification required'; END IF;
  IF (t.kind='HANDOVER' AND cash_count(NEW.denominations)<>NEW.counted) OR (t.kind='DEPOSIT' AND NEW.denominations<>'[]'::jsonb) THEN RAISE EXCEPTION 'Counted notes inconsistent'; END IF;
  NEW.status:=CASE WHEN NEW.counted=t.expected AND t.declared=t.expected THEN 'VERIFIED' ELSE 'DISCREPANCY' END;
 ELSIF NEW.decision='APPROVE' THEN
  IF t.status<>'DISCREPANCY' OR actor_role<>'OWNER' OR NEW."actorId"=t."fromId" THEN RAISE EXCEPTION 'Independent Owner must approve discrepancy'; END IF;
  SELECT * INTO prior FROM "CashReview" WHERE "transferId"=t.id AND sequence=t.sequence;
  NEW.counted:=prior.counted;NEW.denominations:=prior.denominations;NEW.status:='VERIFIED';
 ELSE
  IF actor_role NOT IN ('OWNER','ACCOUNTANT') OR NEW."actorId"=t."fromId" THEN RAISE EXCEPTION 'Independent rejection required'; END IF;
  NEW.status:='REJECTED';NEW.counted:=NULL;
 END IF;
 IF NEW.status='VERIFIED' THEN
  SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
  IF NOT FOUND OR j.kind<>(CASE WHEN t.kind='HANDOVER' THEN 'HANDOVER' ELSE 'DEPOSIT_VERIFY' END) OR j."sourceId"<>NEW.id OR j."actorId"<>NEW."actorId" OR j.date<t.date THEN RAISE EXCEPTION 'Matching cash verification journal required'; END IF;
 ELSIF NEW."journalId" IS NOT NULL THEN RAISE EXCEPTION 'Unverified cash review cannot post'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cash_review_source BEFORE INSERT ON "CashReview" FOR EACH ROW EXECUTE FUNCTION cash_review_guard();
ALTER FUNCTION finance_expected_postings(text) RENAME TO finance_expected_payments;
CREATE FUNCTION finance_expected_postings(jid text) RETURNS TABLE(code text,customer text,supplier text,custodian text,bank text,amount numeric) LANGUAGE sql AS $$
 WITH j AS(SELECT * FROM "JournalEntry" WHERE id=jid),s AS(SELECT t.* FROM j JOIN "CashTransfer" t ON t.id=j."sourceId" AND t."journalId"=j.id WHERE j.kind='DEPOSIT_SUBMIT'),v AS(SELECT t.*,r.counted FROM j JOIN "CashReview" r ON r.id=j."sourceId" AND r."journalId"=j.id JOIN "CashTransfer" t ON t.id=r."transferId" WHERE j.kind IN ('HANDOVER','DEPOSIT_VERIFY') AND r.status='VERIFIED')
 SELECT * FROM finance_expected_payments(jid)
 UNION ALL SELECT 'DEPOSIT_PENDING',NULL,NULL,NULL,NULL,expected FROM s
 UNION ALL SELECT 'CASH',NULL,NULL,"fromId",NULL,-expected FROM s
 UNION ALL SELECT CASE WHEN kind='HANDOVER' THEN 'CASH' ELSE 'BANK' END,NULL,NULL,CASE WHEN kind='HANDOVER' THEN "toId" END,"bankAccountId",counted FROM v
 UNION ALL SELECT CASE WHEN kind='HANDOVER' THEN 'CASH' ELSE 'DEPOSIT_PENDING' END,NULL,NULL,CASE WHEN kind='HANDOVER' THEN "fromId" END,NULL,-expected FROM v
 UNION ALL SELECT 'CASH_DIFF',NULL,NULL,NULL,NULL,expected-counted FROM v;
$$;
CREATE FUNCTION custody_invariants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(SELECT 1 FROM "User" WHERE cash_available(id)<0) THEN RAISE EXCEPTION 'Cash is insufficient or reserved for handover'; END IF;
 IF EXISTS(SELECT 1 FROM "CashTransferState" t WHERE t.kind='DEPOSIT' AND t."verificationJournalId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=t."verificationJournalId") AND EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=t."journalId")) THEN RAISE EXCEPTION 'Reverse deposit verification before deposit submission'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER custody_header AFTER INSERT ON "JournalEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION custody_invariants();
CREATE CONSTRAINT TRIGGER custody_line AFTER INSERT ON "JournalLine" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION custody_invariants();
CREATE CONSTRAINT TRIGGER custody_review AFTER INSERT ON "CashReview" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION custody_invariants();
CREATE CONSTRAINT TRIGGER cash_review_balanced AFTER INSERT ON "CashReview" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
CREATE CONSTRAINT TRIGGER cash_transfer_balanced AFTER INSERT ON "CashTransfer" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
GRANT SELECT,INSERT ON "CashTransfer","CashReview" TO skchicken_runtime;
GRANT SELECT ON "CashTransferState" TO skchicken_runtime;
CREATE OR REPLACE FUNCTION finance_journal_actor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original record;
BEGIN
 PERFORM finance_lock();
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND (role IN ('OWNER','ACCOUNTANT') OR (NEW.kind IN ('PAYMENT','ALLOCATION') AND role IN ('SALES','DRIVER')))) THEN RAISE EXCEPTION 'Finance role required'; END IF;
 IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future journal date forbidden'; END IF;
 IF NEW.kind='REVERSAL' THEN
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND role='OWNER') THEN RAISE EXCEPTION 'Only Owner may reverse'; END IF;
  SELECT * INTO original FROM "JournalEntry" WHERE id=NEW."reversalOf";
  IF NOT FOUND OR original.kind='REVERSAL' OR NEW."sourceId"<>original.id OR NEW.date<original.date THEN RAISE EXCEPTION 'Invalid reversal'; END IF;
  IF original.kind='INVOICE' AND EXISTS(SELECT 1 FROM "CreditNote" c WHERE c."invoiceId"=original."sourceId" AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=c."journalId")) THEN RAISE EXCEPTION 'Reverse active credit notes first'; END IF;
  IF original.kind='PURCHASE' AND EXISTS(SELECT 1 FROM "InventoryRecognition" r JOIN "StockMovement" m ON m."lotId"=r."lotId" JOIN "DeliveryConfirmation" d ON d."dispatchItemId"=m."dispatchItemId" JOIN "ActiveInvoiceItems" a ON a."deliveryId"=d.id WHERE r.id=original."sourceId") THEN RAISE EXCEPTION 'Reverse dependent invoices before inventory recognition'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION payment_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF p.method='GATEWAY' AND NEW.status='VERIFIED' THEN RAISE EXCEPTION 'Gateway verification awaits Phase 4 integration'; END IF;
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
   IF NEW."bankAccountId" IS NOT NULL AND NEW.denominations<>'[]'::jsonb THEN RAISE EXCEPTION 'Bank refund cannot carry cash'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;

COMMIT;
