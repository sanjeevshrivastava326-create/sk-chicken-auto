BEGIN;
CREATE TABLE "ClosingSession"(date text PRIMARY KEY CHECK(date::date::text=date),"actorId" text NOT NULL REFERENCES "User"(id),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE "ClosingCount"(id text PRIMARY KEY,date text NOT NULL REFERENCES "ClosingSession"(date),"custodianId" text NOT NULL REFERENCES "User"(id),sequence integer NOT NULL CHECK(sequence>0),expected numeric(18,2) NOT NULL CHECK(expected>=0),counted numeric(18,2) NOT NULL CHECK(counted>=0),denominations jsonb NOT NULL,"actorId" text NOT NULL REFERENCES "User"(id),evidence text NOT NULL CHECK(length(trim(evidence))>=5),"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(date,"custodianId",sequence));
CREATE TABLE "ClosingEvent"(id text PRIMARY KEY,date text NOT NULL REFERENCES "ClosingSession"(date),sequence integer NOT NULL CHECK(sequence>0),action text NOT NULL CHECK(action IN ('REVIEW','CLOSED','REOPENED')),"actorId" text NOT NULL REFERENCES "User"(id),reason text NOT NULL CHECK(length(trim(reason))>0),evidence text NOT NULL CHECK(length(trim(evidence))>=5),snapshot jsonb NOT NULL,"createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(date,sequence));
CREATE TABLE "ClosingAdjustment"(id text PRIMARY KEY,"countId" text NOT NULL UNIQUE REFERENCES "ClosingCount"(id),amount numeric(18,2) NOT NULL CHECK(amount<>0),"journalId" text NOT NULL UNIQUE REFERENCES "JournalEntry"(id));
ALTER TABLE "JournalEntry" DROP CONSTRAINT "JournalEntry_kind_check";
ALTER TABLE "JournalEntry" ADD CHECK(kind IN ('INVOICE','CREDIT','PURCHASE','OPENING','REVERSAL','PAYMENT','ALLOCATION','REFUND','HANDOVER','DEPOSIT_SUBMIT','DEPOSIT_VERIFY','EXPENSE','REIMBURSEMENT','SUPPLIER_PAY','CASH_ADJUST'));
CREATE VIEW "ClosingState" AS SELECT s.*,COALESCE(e.sequence,0) sequence,COALESCE(e.action,'OPEN') status,e.snapshot FROM "ClosingSession" s LEFT JOIN LATERAL(SELECT * FROM "ClosingEvent" WHERE date=s.date ORDER BY sequence DESC LIMIT 1)e ON true;
CREATE FUNCTION closing_cash(day text) RETURNS TABLE("custodianId" text,name text,opening numeric,received numeric,expenses numeric,other numeric,expected numeric,counted numeric,"countId" text) LANGUAGE sql AS $$
 WITH balances AS(SELECT l."custodianId",sum(CASE WHEN j.date<day THEN l.debit-l.credit ELSE 0 END) opening,sum(CASE WHEN j.date=day AND j.kind='PAYMENT' THEN l.debit-l.credit ELSE 0 END) received,sum(CASE WHEN j.date=day AND j.kind='EXPENSE' THEN l.credit-l.debit ELSE 0 END) expenses,sum(CASE WHEN j.date=day AND j.kind NOT IN ('PAYMENT','EXPENSE') THEN l.debit-l.credit ELSE 0 END) other,sum(l.debit-l.credit) expected FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."accountCode"='CASH' AND j.date<=day GROUP BY 1 HAVING sum(l.debit-l.credit)<>0 OR bool_or(j.date=day))
 SELECT b."custodianId",u.name,b.opening,b.received,b.expenses,b.other,b.expected,c.counted,c.id FROM balances b JOIN "User" u ON u.id=b."custodianId" LEFT JOIN LATERAL(SELECT * FROM "ClosingCount" c WHERE c.date=day AND c."custodianId"=b."custodianId" ORDER BY sequence DESC LIMIT 1)c ON true;
$$;
CREATE FUNCTION closing_snapshot(day text) RETURNS jsonb LANGUAGE sql AS $$
 SELECT jsonb_build_object('date',day,'timezone','Asia/Kolkata','cash',COALESCE((SELECT jsonb_agg(c) FROM closing_cash(day)c),'[]'::jsonb),'accounts',COALESCE((SELECT jsonb_agg(a) FROM (SELECT l."accountCode",sum(l.debit-l.credit) balance FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE j.date<=day GROUP BY 1)a),'[]'::jsonb),'blockers',COALESCE((SELECT jsonb_agg(x) FROM (
 SELECT 'CASH_COUNT' code,c."custodianId" reference,'Missing count or unexplained shortage/excess' message FROM closing_cash(day)c WHERE c.counted IS NULL OR c.expected<>c.counted
 UNION ALL SELECT 'EXPENSE',e.reference,'Expense approval/posting pending' FROM "ExpenseState" e WHERE e.date<=day AND e.status IN ('DRAFT','SUBMITTED','APPROVED')
 UNION ALL SELECT 'CUSTODY',t.reference,'Handover or deposit unresolved' FROM "CashTransferState" t WHERE t.date<=day AND t.status IN ('SUBMITTED','DISCREPANCY')
 UNION ALL SELECT 'REJECTED_DEPOSIT',t.reference,'Cash return evidence/reversal pending' FROM "CashTransferState" t WHERE t.date<=day AND t.kind='DEPOSIT' AND t.status='REJECTED'
 )x),'[]'::jsonb),'warnings',jsonb_build_object('pendingDigital',(SELECT count(*) FROM "PaymentBalances" WHERE date<=day AND status='PENDING_VERIFICATION'),'historicalBillingHolds',(SELECT count(*) FROM "DeliveryBillingReadiness" WHERE NOT "invoiceReady"),'cashDifferenceSuspense',(SELECT COALESCE(sum(l.debit-l.credit),0) FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."accountCode"='CASH_DIFF' AND j.date<=day),'policy','Warnings must be acknowledged in closing evidence; historical holds stay billing-blocked. Operating profit remains provisional.'));
$$;
CREATE FUNCTION closing_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;a record;c record;balance numeric;j record;
BEGIN
 PERFORM finance_lock();
 IF TG_TABLE_NAME='ClosingAdjustment' THEN
  SELECT * INTO c FROM "ClosingCount" WHERE id=NEW."countId";SELECT * INTO j FROM "JournalEntry" WHERE id=NEW."journalId";
  SELECT COALESCE(sum(l.debit-l.credit),0) INTO balance FROM "JournalLine" l JOIN "JournalEntry" e ON e.id=l."entryId" WHERE l."accountCode"='CASH' AND l."custodianId"=c."custodianId" AND e.date<=c.date;
  IF j.id IS NULL OR j.kind<>'CASH_ADJUST' OR j."sourceId"<>NEW.id OR j.date<>c.date OR NEW.amount<>c.counted-balance OR balance<>c.expected OR j."actorId"=c."custodianId" OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=j."actorId" AND active AND role='OWNER') OR c.sequence<>(SELECT max(sequence) FROM "ClosingCount" WHERE date=c.date AND "custodianId"=c."custodianId") THEN RAISE EXCEPTION 'Independent Owner evidenced current count adjustment required'; END IF;
  RETURN NEW;
 END IF;
 SELECT * INTO a FROM "User" WHERE id=NEW."actorId" AND active;
 IF a.id IS NULL OR a.role NOT IN ('OWNER','ACCOUNTANT') THEN RAISE EXCEPTION 'Closing role required'; END IF;
 IF NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date THEN RAISE EXCEPTION 'Future closing forbidden'; END IF;
 IF TG_TABLE_NAME='ClosingSession' THEN RETURN NEW; END IF;
 SELECT * INTO s FROM "ClosingState" WHERE date=NEW.date;
 IF TG_TABLE_NAME='ClosingCount' THEN
  IF s.status='CLOSED' OR NEW."actorId"=NEW."custodianId" OR NEW.sequence<>COALESCE((SELECT max(sequence) FROM "ClosingCount" WHERE date=NEW.date AND "custodianId"=NEW."custodianId"),0)+1 OR cash_count(NEW.denominations)<>NEW.counted THEN RAISE EXCEPTION 'Independent sequenced count required'; END IF;
  SELECT COALESCE(sum(l.debit-l.credit),0) INTO balance FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."accountCode"='CASH' AND l."custodianId"=NEW."custodianId" AND j.date<=NEW.date;
  IF NEW.expected<>balance THEN RAISE EXCEPTION 'Count expected balance stale'; END IF;
 ELSE
  IF NEW.sequence<>s.sequence+1 THEN RAISE EXCEPTION 'Stale closing decision'; END IF;
  IF NEW.action='REVIEW' AND s.status NOT IN ('OPEN','REOPENED','REVIEW') THEN RAISE EXCEPTION 'Cannot review closed day'; END IF;
  IF NEW.action='CLOSED' AND (s.status<>'REVIEW' OR jsonb_array_length(closing_snapshot(NEW.date)->'blockers')>0 OR EXISTS(SELECT 1 FROM "ClosingState" WHERE date>NEW.date AND status='CLOSED')) THEN RAISE EXCEPTION 'Closing blockers or invalid closing sequence'; END IF;
  IF NEW.action='REOPENED' AND (s.status<>'CLOSED' OR a.role<>'OWNER' OR EXISTS(SELECT 1 FROM "ClosingState" WHERE date>NEW.date AND status='CLOSED')) THEN RAISE EXCEPTION 'Only Owner may reopen latest closed day'; END IF;
  NEW.snapshot:=closing_snapshot(NEW.date);
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION closed_day_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE day text;
BEGIN
 PERFORM finance_lock();
 day:=CASE WHEN TG_TABLE_NAME='StockMovement' THEN ((NEW."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date::text ELSE to_jsonb(NEW)->>'date' END;
 IF EXISTS(SELECT 1 FROM "ClosingState" WHERE status='CLOSED' AND date>=day) THEN RAISE EXCEPTION 'Closed period: Owner must reopen latest closing before backdated changes'; END IF;
 RETURN NEW;
END $$;
ALTER FUNCTION finance_expected_postings(text) RENAME TO finance_expected_expenses;
CREATE FUNCTION finance_expected_postings(jid text) RETURNS TABLE(code text,customer text,supplier text,custodian text,bank text,amount numeric,employee text) LANGUAGE sql AS $$
 SELECT * FROM finance_expected_expenses(jid)
 UNION ALL SELECT 'CASH',NULL,NULL,c."custodianId",NULL,a.amount,NULL FROM "ClosingAdjustment" a JOIN "ClosingCount" c ON c.id=a."countId" WHERE a."journalId"=jid
 UNION ALL SELECT 'CASH_DIFF',NULL,NULL,NULL,NULL,-a.amount,NULL FROM "ClosingAdjustment" a WHERE a."journalId"=jid;
$$;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['ClosingSession','ClosingCount','ClosingEvent','ClosingAdjustment'] LOOP
 EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation()',t);
 EXECUTE format('CREATE TRIGGER closing_source BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION closing_guard()',t);
 EXECUTE format('GRANT SELECT,INSERT ON %I TO skchicken_runtime',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['JournalEntry','Payment','ExpenseRevision','CashTransfer','Invoice','StockMovement'] LOOP EXECUTE format('CREATE TRIGGER closed_period BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION closed_day_guard()',t); END LOOP;
END $$;
CREATE CONSTRAINT TRIGGER closing_adjustment_balanced AFTER INSERT ON "ClosingAdjustment" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_validate_journal();
GRANT SELECT ON "ClosingState" TO skchicken_runtime;
COMMIT;
