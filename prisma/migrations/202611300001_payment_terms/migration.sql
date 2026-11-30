BEGIN;
-- Payment terms, printed on every bill. The existing "footer" keeps the
-- delivery (challan) terms that go on each delivery receipt.
ALTER TABLE "BusinessSetting" ADD COLUMN "paymentTerms" text NOT NULL DEFAULT '' CHECK(length("paymentTerms")<=800);
COMMIT;
