BEGIN;
CREATE TABLE "ExpenseCategory"(id text PRIMARY KEY,code text NOT NULL,version integer NOT NULL CHECK(version>0),name text NOT NULL,"ownerAbove" numeric(18,2) NOT NULL CHECK("ownerAbove">=0),active boolean NOT NULL DEFAULT true,"actorId" text REFERENCES "User"(id),evidence text NOT NULL,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(code,version));
CREATE TABLE "Expense"(id text PRIMARY KEY,reference text NOT NULL UNIQUE,"creatorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ExpenseRevision"(id text PRIMARY KEY,"expenseId" text NOT NULL REFERENCES "Expense"(id),version integer NOT NULL CHECK(version>0),"categoryId" text NOT NULL REFERENCES "ExpenseCategory"(id),date text NOT NULL CHECK(date::date::text=date),"incurredAt" timestamp(3) NOT NULL,description text NOT NULL CHECK(length(trim(description))>0),amount numeric(18,2) NOT NULL CHECK(amount>0),source text NOT NULL CHECK(source IN ('CASH','BANK','PERSONAL')),"paidById" text NOT NULL REFERENCES "User"(id),"bankAccountId" text REFERENCES "BankAccount"(id),"tripId" text REFERENCES "Trip"(id),vehicle text,"supplierId" text REFERENCES "Supplier"(id),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"actorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("expenseId",version),CHECK((source='BANK')=("bankAccountId" IS NOT NULL)));
CREATE INDEX ON "ExpenseRevision"(date,"categoryId");
CREATE TABLE "ExpenseEvent"(id text PRIMARY KEY,"expenseId" text NOT NULL REFERENCES "Expense"(id),sequence integer NOT NULL CHECK(sequence>0),"revisionId" text NOT NULL REFERENCES "ExpenseRevision"(id),action text NOT NULL CHECK(action IN ('SUBMITTED','APPROVED','REJECTED','POSTED')),"actorId" text NOT NULL REFERENCES "User"(id),reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"journalId" text UNIQUE REFERENCES "JournalEntry"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("expenseId",sequence),CHECK((action='POSTED')=("journalId" IS NOT NULL)));
CREATE UNIQUE INDEX expense_single_post ON "ExpenseEvent"("expenseId") WHERE action='POSTED';
CREATE TABLE "ExpenseAttachment"(id text PRIMARY KEY,"expenseId" text NOT NULL REFERENCES "Expense"(id),"actorId" text NOT NULL REFERENCES "User"(id),filename text NOT NULL,mime text NOT NULL CHECK(mime IN ('image/png','image/jpeg','application/pdf')),sha256 text NOT NULL CHECK(length(sha256)=64),data text NOT NULL CHECK(length(data)<=700000),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE("expenseId",sha256));
CREATE TABLE "EmployeeReimbursement"(id text PRIMARY KEY,"expenseId" text NOT NULL REFERENCES "Expense"(id),amount numeric(18,2) NOT NULL CHECK(amount>0),"custodianId" text REFERENCES "User"(id),"bankAccountId" text REFERENCES "BankAccount"(id),reference text NOT NULL UNIQUE,denominations jsonb NOT NULL,"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id),CHECK(("custodianId" IS NULL)<>("bankAccountId" IS NULL)));
CREATE TABLE "SupplierSettlement"(id text PRIMARY KEY,"supplierId" text NOT NULL REFERENCES "Supplier"(id),amount numeric(18,2) NOT NULL CHECK(amount>0),"custodianId" text REFERENCES "User"(id),"bankAccountId" text REFERENCES "BankAccount"(id),reference text NOT NULL UNIQUE,denominations jsonb NOT NULL,"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id),CHECK(("custodianId" IS NULL)<>("bankAccountId" IS NULL)));
ALTER TABLE "JournalLine" ADD "employeeId" text REFERENCES "User"(id),ADD CHECK(("accountCode"='EMP_PAYABLE')=("employeeId" IS NOT NULL));
INSERT INTO "LedgerAccount"(code,name,type) VALUES('OPEX','Operating expenses','EXPENSE'),('EMP_PAYABLE','Employee reimbursements payable','LIABILITY');
ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_kind_check";
ALTER TABLE "JournalEntry" ADD CHECK(kind IN ('INVOICE','CREDIT','PURCHASE','OPENING','REVERSAL','PAYMENT','ALLOCATION','REFUND','HANDOVER','DEPOSIT_SUBMIT','DEPOSIT_VERIFY','EXPENSE','REIMBURSEMENT','SUPPLIER_PAY'));
CREATE VIEW "ExpenseState" AS SELECT e.*,r.id AS "revisionId",r.version,r."categoryId",r.date,r."incurredAt",r.description,r.amount,r.source,r."paidById",r."bankAccountId",r."tripId",r.vehicle,r."supplierId",r.evidence,COALESCE(v.sequence,0) sequence,CASE WHEN EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=v."journalId") THEN 'REVERSED' ELSE COALESCE(v.action,'DRAFT') END status,v."journalId" FROM "Expense" e JOIN LATERAL(SELECT * FROM "ExpenseRevision" WHERE "expenseId"=e.id ORDER BY version DESC LIMIT 1)r ON true LEFT JOIN LATERAL(SELECT * FROM "ExpenseEvent" WHERE "expenseId"=e.id ORDER BY sequence DESC LIMIT 1)v ON true;
CREATE FUNCTION expense_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;a record;c record;j record;
BEGIN
 PERFORM finance_lock();
 IF TG_TABLE_NAME='ExpenseCategory' THEN
  IF (NEW."actorId" IS NULL AND current_user='skchicken_runtime') OR (NEW."actorId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."actorId" AND active AND role='OWNER')) THEN RAISE EXCEPTION 'Owner category policy required'; END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='Expense' THEN
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."creatorId" AND active) THEN RAISE EXCEPTION 'Active expense creator required'; END IF; RETURN NEW;
 END IF;
 SELECT * INTO s FROM "ExpenseState" WHERE id=NEW."expenseId";
 SELECT * INTO a FROM "User" WHERE id=NEW."actorId" AND active;
 IF a.id IS NULL THEN RAISE EXCEPTION 'Active actor required'; END IF;
 IF TG_TABLE_NAME='ExpenseRevision' THEN
  IF EXISTS(SELECT 1 FROM "ExpenseEvent" WHERE "expenseId"=NEW."expenseId") OR NEW.version<>COALESCE(s.version,0)+1 THEN RAISE EXCEPTION 'Only unsubmitted drafts can be edited'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "Expense" WHERE id=NEW."expenseId" AND "creatorId"=a.id) AND a.role NOT IN ('OWNER','ACCOUNTANT') THEN RAISE EXCEPTION 'Expense edit forbidden'; END IF;
  SELECT * INTO c FROM "ExpenseCategory" WHERE id=NEW."categoryId";
  IF NOT c.active OR (NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date) OR ((NEW."incurredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date::text<>NEW.date) THEN RAISE EXCEPTION 'Invalid expense category or date/time'; END IF;
  IF a.role NOT IN ('OWNER','ACCOUNTANT') AND (NEW."paidById"<>a.id OR NEW.source='BANK' OR (NEW."tripId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "Trip" WHERE id=NEW."tripId" AND "driverId"=a.id))) THEN RAISE EXCEPTION 'Own cash/personal assigned trip expense only'; END IF;
 ELSIF TG_TABLE_NAME='ExpenseAttachment' THEN
  IF s.status<>'DRAFT' OR (s."creatorId"<>a.id AND a.role NOT IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Evidence can only be attached to authorised draft'; END IF;
 ELSE
  IF s.id IS NULL OR NEW.sequence<>s.sequence+1 OR NEW."revisionId"<>s."revisionId" THEN RAISE EXCEPTION 'Stale expense revision or event'; END IF;
  SELECT * INTO c FROM "ExpenseCategory" WHERE id=s."categoryId";
  IF NEW.action='SUBMITTED' THEN
   IF s.status<>'DRAFT' OR (a.id<>s."creatorId" AND a.role NOT IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Invalid submission'; END IF;
  ELSIF NEW.action IN ('APPROVED','REJECTED') THEN
   IF s.status<>'SUBMITTED' OR a.role NOT IN ('OWNER','ACCOUNTANT') OR a.id IN (s."creatorId",s."paidById") OR (NEW.action='APPROVED' AND s.amount>c."ownerAbove" AND a.role<>'OWNER') THEN RAISE EXCEPTION 'Independent authorised expense approval required'; END IF;
  ELSE
   IF s.status<>'APPROVED' OR a.role NOT IN ('OWNER','ACCOUNTANT') THEN RAISE EXCEPTION 'Approved expense required'; END IF;
   SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
   IF j.id IS NULL OR j.kind<>'EXPENSE' OR j."sourceId"<>NEW.id OR j."actorId"<>a.id OR j.date<>s.date THEN RAISE EXCEPTION 'Expense source journal mismatch'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION expense_payout_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;j record;
BEGIN
 PERFORM finance_lock(); SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
 IF j.id IS NULL OR j."sourceId"<>NEW.id OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND active AND role IN ('OWNER','ACCOUNTANT')) THEN RAISE EXCEPTION 'Authorised payout journal required'; END IF;
 IF TG_TABLE_NAME='EmployeeReimbursement' THEN
  SELECT * INTO s FROM "ExpenseState" WHERE id=NEW."expenseId";
  IF s.status<>'POSTED' OR s.source<>'PERSONAL' OR j.kind<>'REIMBURSEMENT' OR j.date<s.date OR j."actorId"=s."paidById" THEN RAISE EXCEPTION 'Independent payout of posted personal expense required'; END IF;
 ELSE
  IF j.kind<>'SUPPLIER_PAY' THEN RAISE EXCEPTION 'Supplier payout required'; END IF;
 END IF;
 IF NEW."custodianId" IS NOT NULL AND (cash_count(NEW.denominations)<>NEW.amount OR NEW."custodianId"<>j."actorId") THEN RAISE EXCEPTION 'Payer cash count mismatch'; END IF;
 IF NEW."bankAccountId" IS NOT NULL AND NEW.denominations<>'[]'::jsonb THEN RAISE EXCEPTION 'Bank payout cannot carry cash notes'; END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION finance_expected_postings(text) RENAME TO finance_expected_3b;
CREATE FUNCTION finance_expected_postings(jid text) RETURNS TABLE(code text,customer text,supplier text,custodian text,bank text,amount numeric,employee text) LANGUAGE sql AS $$
 WITH j AS(SELECT * FROM "JournalEntry" WHERE id=jid),e AS(SELECT r.* FROM j JOIN "ExpenseEvent" v ON v.id=j."sourceId" AND v."journalId"=j.id JOIN "ExpenseRevision" r ON r.id=v."revisionId" WHERE j.kind='EXPENSE' AND v.action='POSTED'),r AS(SELECT p.*,s."paidById" FROM j JOIN "EmployeeReimbursement" p ON p.id=j."sourceId" AND p."journalId"=j.id JOIN "ExpenseState" s ON s.id=p."expenseId" WHERE j.kind='REIMBURSEMENT'),s AS(SELECT p.* FROM j JOIN "SupplierSettlement" p ON p.id=j."sourceId" AND p."journalId"=j.id WHERE j.kind='SUPPLIER_PAY')
 SELECT x.*,NULL::text FROM finance_expected_3b(jid)x WHERE NOT EXISTS(SELECT 1 FROM j WHERE kind='REVERSAL')
 UNION ALL SELECT l."accountCode",l."customerId",l."supplierId",l."custodianId",l."bankAccountId",l.credit-l.debit,l."employeeId" FROM j JOIN "JournalLine" l ON l."entryId"=j."reversalOf" WHERE j.kind='REVERSAL'
 UNION ALL SELECT 'OPEX',NULL,NULL,NULL,NULL,amount,NULL FROM e
 UNION ALL SELECT CASE source WHEN 'CASH' THEN 'CASH' WHEN 'BANK' THEN 'BANK' ELSE 'EMP_PAYABLE' END,NULL,NULL,CASE WHEN source='CASH' THEN "paidById" END,"bankAccountId",-amount,CASE WHEN source='PERSONAL' THEN "paidById" END FROM e
 UNION ALL SELECT 'EMP_PAYABLE',NULL,NULL,NULL,NULL,amount,"paidById" FROM r
 UNION ALL SELECT CASE WHEN "custodianId" IS NULL THEN 'BANK' ELSE 'CASH' END,NULL,NULL,"custodianId","bankAccountId",-amount,NULL FROM r
 UNION ALL SELECT 'AP',NULL,"supplierId",NULL,NULL,amount,NULL FROM s
 UNION ALL SELECT CASE WHEN "custodianId" IS NULL THEN 'BANK' ELSE 'CASH' END,NULL,NULL,"custodianId","bankAccountId",-amount,NULL FROM s;
$$;
CREATE OR REPLACE FUNCTION finance_validate_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE jid text;
BEGIN
 jid:=CASE WHEN TG_TABLE_NAME='JournalEntry' THEN to_jsonb(NEW)->>'id' WHEN TG_TABLE_NAME='JournalLine' THEN to_jsonb(NEW)->>'entryId' ELSE to_jsonb(NEW)->>'journalId' END;
 IF jid IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM finance_expected_postings(jid)) THEN RAISE EXCEPTION 'Journal requires a linked posted source'; END IF;
 IF (SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "entryId"=jid)<>0 THEN RAISE EXCEPTION 'Journal is not balanced'; END IF;
 IF EXISTS(WITH expected AS(SELECT code,COALESCE(customer,'') c,COALESCE(supplier,'') s,COALESCE(custodian,'') u,COALESCE(bank,'') b,COALESCE(employee,'') p,sum(amount) amount FROM finance_expected_postings(jid) GROUP BY 1,2,3,4,5,6),actual AS(SELECT "accountCode" code,COALESCE("customerId",'') c,COALESCE("supplierId",'') s,COALESCE("custodianId",'') u,COALESCE("bankAccountId",'') b,COALESCE("employeeId",'') p,sum(debit-credit) amount FROM "JournalLine" WHERE "entryId"=jid GROUP BY 1,2,3,4,5,6) SELECT 1 FROM expected e FULL JOIN actual a USING(code,c,s,u,b,p) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)) THEN RAISE EXCEPTION 'Journal does not match its authoritative source'; END IF;
 RETURN NULL;
END $$;
CREATE FUNCTION expense_invariants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(SELECT 1 FROM "ExpenseState" e JOIN "EmployeeReimbursement" r ON r."expenseId"=e.id WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId") GROUP BY e.id,e.amount,e.status HAVING sum(r.amount)>CASE WHEN e.status='POSTED' THEN e.amount ELSE 0 END) THEN RAISE EXCEPTION 'Reimbursement exceeds active expense'; END IF;
 IF EXISTS(SELECT 1 FROM "JournalLine" WHERE "accountCode"='EMP_PAYABLE' GROUP BY "employeeId" HAVING sum(credit-debit)<0) THEN RAISE EXCEPTION 'Negative employee payable'; END IF;
 IF EXISTS(SELECT 1 FROM "SupplierSettlement" s WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=s."journalId") AND (SELECT COALESCE(sum(credit-debit),0) FROM "JournalLine" WHERE "accountCode"='AP' AND "supplierId"=s."supplierId")<0) THEN RAISE EXCEPTION 'Supplier overpayment forbidden'; END IF;
 RETURN NULL;
END $$;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['ExpenseCategory','Expense','ExpenseRevision','ExpenseEvent','ExpenseAttachment','EmployeeReimbursement','SupplierSettlement'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO skchicken_runtime',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['ExpenseCategory','Expense','ExpenseRevision','ExpenseEvent','ExpenseAttachment'] LOOP EXECUTE format('CREATE TRIGGER expense_source BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION expense_guard()',t); END LOOP;
 FOREACH t IN ARRAY ARRAY['EmployeeReimbursement','SupplierSettlement'] LOOP EXECUTE format('CREATE TRIGGER expense_payout_source BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION expense_payout_guard()',t); END LOOP;
 FOREACH t IN ARRAY ARRAY['ExpenseEvent','EmployeeReimbursement','SupplierSettlement'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER expense_balanced AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal()',t); END LOOP;
 FOREACH t IN ARRAY ARRAY['JournalEntry','JournalLine','EmployeeReimbursement','SupplierSettlement'] LOOP EXECUTE format('CREATE CONSTRAINT TRIGGER expense_integrity AFTER INSERT ON %I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION expense_invariants()',t); END LOOP;
END $$;
GRANT SELECT ON "ExpenseState" TO skchicken_runtime;
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-1','CAT1',1,'Diesel/fuel',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-2','CAT2',1,'Toll',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-3','CAT3',1,'Loading and unloading',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-4','CAT4',1,'Driver food',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-5','CAT5',1,'Vehicle maintenance',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-6','CAT6',1,'Repairs',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-7','CAT7',1,'Labour',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-8','CAT8',1,'Utilities',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-9','CAT9',1,'Rent',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-10','CAT10',1,'Office expenses',0,'Provisional independent Owner approval default; business policy approval pending');
INSERT INTO "ExpenseCategory"(id,code,version,name,"ownerAbove",evidence) VALUES('expense-category-11','CAT11',1,'Miscellaneous operating expenses',0,'Provisional independent Owner approval default; business policy approval pending');
COMMIT;
