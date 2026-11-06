BEGIN;
CREATE FUNCTION supplier_chronology() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM finance_lock();
 IF EXISTS(WITH daily AS(SELECT l."supplierId",j.date,sum(l.credit-l.debit) movement FROM "JournalLine" l JOIN "JournalEntry" j ON j.id=l."entryId" WHERE l."accountCode"='AP' AND EXISTS(SELECT 1 FROM "SupplierSettlement" s WHERE s."supplierId"=l."supplierId") GROUP BY 1,2),running AS(SELECT sum(movement) OVER(PARTITION BY "supplierId" ORDER BY date ROWS UNBOUNDED PRECEDING) balance FROM daily) SELECT 1 FROM running WHERE balance<0) THEN RAISE EXCEPTION 'Supplier payout predates available payable or overpays source'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER supplier_balance_date AFTER INSERT ON "JournalLine" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION supplier_chronology();
COMMIT;
