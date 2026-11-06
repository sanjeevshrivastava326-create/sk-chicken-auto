BEGIN;
-- PostgreSQL regular expressions allow at most 255 repetitions; express the
-- 512-character Meta template-name limit as a pattern plus a length check.
ALTER TABLE "WhatsAppTemplate" DROP CONSTRAINT "WhatsAppTemplate_name_check";
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_name_check" CHECK(name ~ '^[a-z0-9_]+$' AND length(name) BETWEEN 1 AND 512);
COMMIT;
