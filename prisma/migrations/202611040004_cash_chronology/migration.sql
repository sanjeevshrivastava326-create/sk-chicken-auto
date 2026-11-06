BEGIN;
CREATE FUNCTION finance_cash_chronology() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(WITH daily AS (
  SELECT l."accountCode" code,COALESCE(l."custodianId",l."bankAccountId") party,j.date,sum(l.debit-l.credit) movement
  FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId"
  WHERE l."accountCode" IN ('CASH','BANK') GROUP BY 1,2,3
 ), running AS (SELECT sum(movement) OVER(PARTITION BY code,party ORDER BY date ROWS UNBOUNDED PRECEDING) balance FROM daily)
 SELECT 1 FROM running WHERE balance<0) THEN RAISE EXCEPTION 'Cash or bank withdrawal predates available funding'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER cash_chronology_header AFTER INSERT ON "JournalEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_cash_chronology();
CREATE CONSTRAINT TRIGGER cash_chronology_line AFTER INSERT ON "JournalLine" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION finance_cash_chronology();
COMMIT;
