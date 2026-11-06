BEGIN;
CREATE TABLE "BankAccount"(id text PRIMARY KEY,label text NOT NULL,reference text NOT NULL UNIQUE,"actorId" text NOT NULL REFERENCES "User"(id),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "CashDenomination"(value numeric(12,2) PRIMARY KEY CHECK(value>0),"actorId" text REFERENCES "User"(id),evidence text NOT NULL,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
INSERT INTO "CashDenomination"(value,evidence) VALUES(500,'Initial configured INR note value'),(200,'Initial configured INR note value'),(100,'Initial configured INR note value'),(50,'Initial configured INR note value'),(20,'Initial configured INR note value'),(10,'Initial configured INR note value');
CREATE TRIGGER bank_owner BEFORE INSERT ON "BankAccount" FOR EACH ROW EXECUTE FUNCTION finance_owner_config();
CREATE TRIGGER denomination_owner BEFORE INSERT ON "CashDenomination" FOR EACH ROW EXECUTE FUNCTION finance_owner_config();
INSERT INTO "LedgerAccount"(code,name,type) VALUES ('CASH','Cash held by employee','ASSET'),('BANK','Confirmed bank funds','ASSET'),('ADVANCE','Unallocated customer advances','LIABILITY'),('CASH_DIFF','Cash discrepancy pending accounting disposition','ASSET'),('DEPOSIT_PENDING','Cash deposited awaiting bank confirmation','ASSET');
ALTER TABLE "JournalLine" ADD COLUMN "custodianId" text REFERENCES "User"(id), ADD COLUMN "bankAccountId" text REFERENCES "BankAccount"(id);
DO $$ DECLARE r record; BEGIN FOR r IN SELECT conname FROM pg_constraint WHERE conrelid='"JournalLine"'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%customerId%' LOOP EXECUTE format('ALTER TABLE "JournalLine" DROP CONSTRAINT %I',r.conname); END LOOP; END $$;
ALTER TABLE "JournalLine" ADD CHECK (("accountCode" IN ('AR','ADVANCE'))=("customerId" IS NOT NULL)), ADD CHECK (("accountCode"='CASH')=("custodianId" IS NOT NULL)), ADD CHECK (("accountCode"='BANK')=("bankAccountId" IS NOT NULL));
CREATE INDEX "JournalLine_custodian_idx" ON "JournalLine"("custodianId");
CREATE INDEX "JournalLine_bank_idx" ON "JournalLine"("bankAccountId");
ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_kind_check";
ALTER TABLE "JournalEntry" ADD CHECK(kind IN ('INVOICE','CREDIT','PURCHASE','OPENING','REVERSAL','PAYMENT','ALLOCATION','REFUND','HANDOVER','DEPOSIT_SUBMIT','DEPOSIT_VERIFY'));
CREATE TABLE "Payment"(id text PRIMARY KEY,"collectionId" text NOT NULL,reference text NOT NULL UNIQUE,"customerId" text NOT NULL REFERENCES "Customer"(id),"collectorId" text NOT NULL REFERENCES "User"(id),method text NOT NULL CHECK(method IN ('CASH','UPI','BANK','GATEWAY')),amount numeric(18,2) NOT NULL CHECK(amount>0),date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),"bankAccountId" text REFERENCES "BankAccount"(id),"externalReference" text,evidence text NOT NULL CHECK(length(trim(evidence))>=5),denominations jsonb NOT NULL,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("bankAccountId","externalReference"),CHECK((method='CASH' AND "bankAccountId" IS NULL AND "externalReference" IS NULL) OR (method<>'CASH' AND "bankAccountId" IS NOT NULL AND length(trim("externalReference"))>=3)));
CREATE INDEX "Payment_customerId_date_idx" ON "Payment"("customerId",date);
CREATE INDEX "Payment_collectorId_date_idx" ON "Payment"("collectorId",date);
CREATE TABLE "PaymentDecision"(id text PRIMARY KEY,"paymentId" text NOT NULL UNIQUE REFERENCES "Payment"(id),status text NOT NULL CHECK(status IN ('VERIFIED','REJECTED')),"actorId" text NOT NULL REFERENCES "User"(id),reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"journalId" text UNIQUE REFERENCES "JournalEntry"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CHECK((status='VERIFIED')=("journalId" IS NOT NULL)));
CREATE TABLE "PaymentAllocation"(id text PRIMARY KEY,"paymentId" text NOT NULL REFERENCES "Payment"(id),"invoiceId" text NOT NULL REFERENCES "Invoice"(id),amount numeric(18,2) NOT NULL CHECK(amount>0),"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id));
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");
CREATE INDEX "PaymentAllocation_invoiceId_idx" ON "PaymentAllocation"("invoiceId");
CREATE TABLE "PaymentRefund"(id text PRIMARY KEY,"paymentId" text NOT NULL REFERENCES "Payment"(id),amount numeric(18,2) NOT NULL CHECK(amount>0),"custodianId" text REFERENCES "User"(id),"bankAccountId" text REFERENCES "BankAccount"(id),reference text NOT NULL UNIQUE,denominations jsonb NOT NULL,"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id),CHECK(("custodianId" IS NULL)<>("bankAccountId" IS NULL)));
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['BankAccount','CashDenomination','Payment','PaymentDecision','PaymentAllocation','PaymentRefund'] LOOP EXECUTE format('CREATE TRIGGER payment_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t); END LOOP; END $$;
CREATE FUNCTION cash_count(notes jsonb) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE n jsonb; total numeric:=0;
BEGIN
 IF jsonb_typeof(notes)<>'array' OR jsonb_array_length(notes)>30 THEN RAISE EXCEPTION 'Invalid denomination list'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(notes) x GROUP BY (x->>'value')::numeric HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate denomination'; END IF;
 FOR n IN SELECT * FROM jsonb_array_elements(notes) LOOP
  IF (n->>'count') !~ '^\d{1,7}$' OR NOT EXISTS(SELECT 1 FROM "CashDenomination" WHERE value=(n->>'value')::numeric) THEN RAISE EXCEPTION 'Invalid denomination or note count'; END IF;
  total:=total+(n->>'value')::numeric*(n->>'count')::numeric;
 END LOOP;
 RETURN total;
END $$;
CREATE FUNCTION can_collect(actor text,customer text) RETURNS boolean LANGUAGE sql AS $$
 SELECT EXISTS(SELECT 1 FROM "User" u WHERE u.id=actor AND u.active AND (u.role IN ('OWNER','ACCOUNTANT','SALES') OR (u.role='DRIVER' AND EXISTS(SELECT 1 FROM "Trip" t JOIN "Dispatch" d ON d."tripId"=t.id JOIN "DispatchItem" x ON x."dispatchId"=d.id JOIN "SalesOrderItem" i ON i.id=x."orderItemId" JOIN "SalesOrder" o ON o.id=i."orderId" WHERE t."driverId"=actor AND d.status='CONFIRMED' AND o."customerId"=customer))))
$$;
CREATE VIEW "ActiveAllocations" AS SELECT a.* FROM "PaymentAllocation" a WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=a."journalId");
CREATE VIEW "PaymentBalances" AS SELECT p.*,d."journalId",d."actorId" AS "verifierId",d."createdAt" AS "verifiedAt",CASE WHEN EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=d."journalId") THEN 'REVERSED' ELSE COALESCE(d.status,'PENDING_VERIFICATION') END AS status,COALESCE((SELECT sum(amount) FROM "ActiveAllocations" a WHERE a."paymentId"=p.id),0) AS allocated,COALESCE((SELECT sum(r.amount) FROM "PaymentRefund" r WHERE r."paymentId"=p.id AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId")),0) AS refunded FROM "Payment" p LEFT JOIN "PaymentDecision" d ON d."paymentId"=p.id;
CREATE VIEW "InvoiceBalances" AS SELECT i.id,i."customerId",i.date,i.number,i.status,i."journalId",COALESCE((SELECT sum(net+cgst+sgst+igst+cess) FROM "InvoiceItem" WHERE "invoiceId"=i.id),0) AS total,COALESCE((SELECT sum(c.net+c.cgst+c.sgst+c.igst+c.cess) FROM "CreditNote" c WHERE c."invoiceId"=i.id AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=c."journalId")),0) AS credited,COALESCE((SELECT sum(amount) FROM "ActiveAllocations" WHERE "invoiceId"=i.id),0) AS paid,EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=i."journalId") AS reversed FROM "Invoice" i;
CREATE FUNCTION payment_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF TG_TABLE_NAME='PaymentAllocation' THEN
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
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['Payment','PaymentDecision','PaymentAllocation','PaymentRefund'] LOOP EXECUTE format('CREATE TRIGGER payment_source BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION payment_source_guard()',t); END LOOP; END $$;
CREATE FUNCTION finance_expected_postings(jid text) RETURNS TABLE(code text,customer text,supplier text,custodian text,bank text,amount numeric) LANGUAGE sql AS $$
 WITH j AS (SELECT * FROM "JournalEntry" WHERE id=jid), paid AS(SELECT p.*,d.id FROM j JOIN "PaymentDecision" d ON d.id=j."sourceId" AND d."journalId"=j.id JOIN "Payment" p ON p.id=d."paymentId" WHERE j.kind='PAYMENT' AND d.status='VERIFIED'), alloc AS(SELECT a.*,p."customerId" FROM j JOIN "PaymentAllocation" a ON a.id=j."sourceId" AND a."journalId"=j.id JOIN "Payment" p ON p.id=a."paymentId" WHERE j.kind='ALLOCATION'), refund AS(SELECT r.*,p."customerId" FROM j JOIN "PaymentRefund" r ON r.id=j."sourceId" AND r."journalId"=j.id JOIN "Payment" p ON p.id=r."paymentId" WHERE j.kind='REFUND')
 SELECT e.code,e.customer,e.supplier,NULL,NULL,e.amount FROM finance_expected_lines(jid) e WHERE NOT EXISTS(SELECT 1 FROM j WHERE kind='REVERSAL')
 UNION ALL SELECT l."accountCode",l."customerId",l."supplierId",l."custodianId",l."bankAccountId",l.credit-l.debit FROM j JOIN "JournalLine" l ON l."entryId"=j."reversalOf" WHERE j.kind='REVERSAL'
 UNION ALL SELECT CASE WHEN method='CASH' THEN 'CASH' ELSE 'BANK' END,NULL,NULL,CASE WHEN method='CASH' THEN "collectorId" END,"bankAccountId",amount FROM paid
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,-amount FROM paid
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,amount FROM alloc
 UNION ALL SELECT 'AR',"customerId",NULL,NULL,NULL,-amount FROM alloc
 UNION ALL SELECT 'ADVANCE',"customerId",NULL,NULL,NULL,amount FROM refund
 UNION ALL SELECT CASE WHEN "custodianId" IS NULL THEN 'BANK' ELSE 'CASH' END,NULL,NULL,"custodianId","bankAccountId",-amount FROM refund;
$$;
CREATE OR REPLACE FUNCTION finance_validate_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE jid text;
BEGIN
 jid:=CASE WHEN TG_TABLE_NAME='JournalEntry' THEN to_jsonb(NEW)->>'id' WHEN TG_TABLE_NAME='JournalLine' THEN to_jsonb(NEW)->>'entryId' ELSE to_jsonb(NEW)->>'journalId' END;
 IF jid IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM finance_expected_postings(jid)) THEN RAISE EXCEPTION 'Journal requires a linked posted source'; END IF;
 IF (SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "entryId"=jid)<>0 THEN RAISE EXCEPTION 'Journal is not balanced'; END IF;
 IF EXISTS(WITH expected AS(SELECT code,COALESCE(customer,'') c,COALESCE(supplier,'') s,COALESCE(custodian,'') u,COALESCE(bank,'') b,sum(amount) amount FROM finance_expected_postings(jid) GROUP BY 1,2,3,4,5),actual AS(SELECT "accountCode" code,COALESCE("customerId",'') c,COALESCE("supplierId",'') s,COALESCE("custodianId",'') u,COALESCE("bankAccountId",'') b,sum(debit-credit) amount FROM "JournalLine" WHERE "entryId"=jid GROUP BY 1,2,3,4,5) SELECT 1 FROM expected e FULL JOIN actual a USING(code,c,s,u,b) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)) THEN RAISE EXCEPTION 'Journal does not match its authoritative source'; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION payment_invariants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(SELECT 1 FROM "Payment" p WHERE p.method='CASH' AND NOT EXISTS(SELECT 1 FROM "PaymentDecision" d WHERE d."paymentId"=p.id AND d.status='VERIFIED')) THEN RAISE EXCEPTION 'Cash requires atomic posting'; END IF;
 IF EXISTS(SELECT 1 FROM "PaymentBalances" WHERE allocated+refunded>CASE WHEN status='VERIFIED' THEN amount ELSE 0 END) THEN RAISE EXCEPTION 'Payment over-allocation or dependent reversal'; END IF;
 IF EXISTS(SELECT 1 FROM "InvoiceBalances" WHERE paid+credited>total OR (paid>0 AND (status<>'POSTED' OR reversed))) THEN RAISE EXCEPTION 'Invoice over-allocation or dependent reversal'; END IF;
 IF EXISTS(SELECT 1 FROM "JournalLine" WHERE "accountCode" IN ('CASH','BANK') GROUP BY "accountCode","custodianId","bankAccountId" HAVING sum(debit-credit)<0) THEN RAISE EXCEPTION 'Insufficient cash custody or bank funds'; END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['PaymentDecision','PaymentAllocation','PaymentRefund'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER payment_balanced AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal()',t); END LOOP;
FOREACH t IN ARRAY ARRAY['Payment','PaymentDecision','PaymentAllocation','PaymentRefund','JournalEntry','JournalLine','CreditNote'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER payment_integrity AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payment_invariants()',t); END LOOP; END $$;
GRANT SELECT,INSERT ON "BankAccount","CashDenomination","Payment","PaymentDecision","PaymentAllocation","PaymentRefund" TO skchicken_runtime;
GRANT SELECT ON "ActiveAllocations","PaymentBalances","InvoiceBalances" TO skchicken_runtime;
CREATE OR REPLACE FUNCTION finance_journal_actor() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE original record;
BEGIN
 PERFORM finance_lock();
 IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND (role IN ('OWNER','ACCOUNTANT') OR (NEW.kind='PAYMENT' AND role IN ('SALES','DRIVER')))) THEN RAISE EXCEPTION 'Finance role required'; END IF;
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
COMMIT;
