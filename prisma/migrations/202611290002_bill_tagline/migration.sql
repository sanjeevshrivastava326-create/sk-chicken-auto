BEGIN;
-- A line under the business name on bills, e.g. "Wholesale and retail chicken supplier".
ALTER TABLE "BusinessSetting" ADD COLUMN tagline text NOT NULL DEFAULT '' CHECK(length(tagline)<=100);
COMMIT;
