-- Prisma timestamp columns represent UTC instants. Use UTC for database defaults
-- and trigger-generated values as well as application-generated timestamps.
-- Existing records are intentionally not rewritten; their original evidence stays intact.
BEGIN;
SET TIME ZONE 'UTC';
DO $$ BEGIN
 EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
END $$;
COMMIT;
