BEGIN;
CREATE OR REPLACE FUNCTION cash_count(notes jsonb) RETURNS numeric LANGUAGE plpgsql AS $$
DECLARE n jsonb; total numeric:=0;
BEGIN
 IF jsonb_typeof(notes)<>'array' OR jsonb_array_length(notes)>30 THEN RAISE EXCEPTION 'Invalid denomination list'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(notes) x GROUP BY (x->>'value')::numeric HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate denomination'; END IF;
 FOR n IN SELECT * FROM jsonb_array_elements(notes) LOOP
  IF jsonb_typeof(n)<>'object' OR n->>'count' IS NULL OR (n->>'count') !~ '^\d{1,7}$' OR NOT EXISTS(SELECT 1 FROM "CashDenomination" WHERE value=(n->>'value')::numeric) THEN RAISE EXCEPTION 'Invalid denomination or note count'; END IF;
  total:=total+(n->>'value')::numeric*(n->>'count')::numeric;
 END LOOP;
 RETURN total;
END $$;

COMMIT;
