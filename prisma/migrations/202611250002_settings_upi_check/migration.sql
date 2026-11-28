BEGIN;
-- PostgreSQL regular expressions allow at most 255 repetitions.
ALTER TABLE "BusinessSetting" DROP CONSTRAINT "BusinessSetting_upiId_check";
ALTER TABLE "BusinessSetting" ADD CONSTRAINT "BusinessSetting_upiId_check" CHECK("upiId"='' OR "upiId" ~ '^[A-Za-z0-9._-]{2,255}@[A-Za-z0-9.-]{2,64}$');
COMMIT;
