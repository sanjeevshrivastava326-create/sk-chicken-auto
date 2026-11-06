BEGIN;
CREATE OR REPLACE FUNCTION expense_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NOT c.active OR c.version<>(SELECT max(version) FROM "ExpenseCategory" WHERE code=c.code) OR (NEW.date::date>(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date) OR ((NEW."incurredAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Kolkata')::date::text<>NEW.date) THEN RAISE EXCEPTION 'Invalid expense category or date/time'; END IF;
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
COMMIT;
