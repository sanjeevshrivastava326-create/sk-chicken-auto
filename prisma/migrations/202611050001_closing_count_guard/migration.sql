BEGIN;
ALTER TABLE "ClosingEvent" ADD "acknowledgeWarnings" boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION closing_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;a record;c record;balance numeric;journal_row record;
BEGIN
 PERFORM finance_lock();
 IF TG_TABLE_NAME='ClosingAdjustment' THEN
  SELECT * INTO c FROM "ClosingCount" WHERE id=NEW."countId";SELECT * INTO journal_row FROM "JournalEntry" WHERE id=NEW."journalId";
  SELECT COALESCE(sum(l.debit-l.credit),0) INTO balance FROM "JournalLine" l JOIN "JournalEntry" e ON e.id=l."entryId" WHERE l."accountCode"='CASH' AND l."custodianId"=c."custodianId" AND e.date<=c.date;
  IF journal_row.id IS NULL OR journal_row.kind<>'CASH_ADJUST' OR journal_row."sourceId"<>NEW.id OR journal_row.date<>c.date OR NEW.amount<>c.counted-balance OR balance<>c.expected OR journal_row."actorId"=c."custodianId" OR NOT EXISTS(SELECT 1 FROM "User" WHERE id=journal_row."actorId" AND active AND role='OWNER') OR c.sequence<>(SELECT max(sequence) FROM "ClosingCount" WHERE date=c.date AND "custodianId"=c."custodianId") THEN RAISE EXCEPTION 'Independent Owner evidenced current count adjustment required'; END IF;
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
  IF NEW.action='CLOSED' AND (NOT NEW."acknowledgeWarnings" OR s.status<>'REVIEW' OR jsonb_array_length(closing_snapshot(NEW.date)->'blockers')>0 OR EXISTS(SELECT 1 FROM "ClosingState" WHERE date>NEW.date AND status='CLOSED')) THEN RAISE EXCEPTION 'Closing blockers or invalid closing sequence'; END IF;
  IF NEW.action='REOPENED' AND (s.status<>'CLOSED' OR a.role<>'OWNER' OR EXISTS(SELECT 1 FROM "ClosingState" WHERE date>NEW.date AND status='CLOSED')) THEN RAISE EXCEPTION 'Only Owner may reopen latest closed day'; END IF;
  NEW.snapshot:=closing_snapshot(NEW.date);
 END IF;
 RETURN NEW;
END $$;
COMMIT;
