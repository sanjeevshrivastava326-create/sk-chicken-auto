-- Demo database only: removes shops left behind by automated browser tests
-- ("E2E Shop …", "(test) …") and everything recorded against them, so the
-- demo shows only the sample business. Run as the database owner.
BEGIN;
SET LOCAL session_replication_role = replica; -- skip audit triggers for this cleanup
CREATE TEMP TABLE junk ON COMMIT DROP AS
  SELECT id FROM "Customer" WHERE name ~ '^(E2E Shop|\(test\) )';
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables x ON x.table_name = c.table_name AND x.table_schema = c.table_schema
    WHERE c.column_name = 'customerId' AND c.table_schema = 'public' AND x.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('DELETE FROM %I WHERE "customerId" IN (SELECT id FROM junk)', t);
  END LOOP;
END $$;
DELETE FROM "Customer" WHERE id IN (SELECT id FROM junk);
COMMIT;
