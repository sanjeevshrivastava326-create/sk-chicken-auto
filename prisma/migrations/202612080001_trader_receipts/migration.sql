BEGIN;
-- Trader receipts: a trader buys from us and sells on to his own shops, which
-- are not our customers. One trader receipt (number T00001…) has a line per
-- drop ("Delivered at …", birds, kg, rate). Each line is stored as a normal
-- delivery receipt on the trader's own account, so dues, payments, profit and
-- shrinkage work as for any shop. Existing rows are unchanged (defaults only).
ALTER TABLE "Customer" ADD COLUMN "traderAccount" boolean NOT NULL DEFAULT false;
ALTER TABLE "Customer" ADD CONSTRAINT trader_account_has_trader CHECK (NOT "traderAccount" OR "traderId" IS NOT NULL);
CREATE UNIQUE INDEX "Customer_traderAccount_key" ON "Customer"("traderId") WHERE "traderAccount";
ALTER TABLE "DeliveryReceipt" ADD COLUMN "deliveredAt" text NOT NULL DEFAULT '' CHECK (length("deliveredAt") <= 120);
ALTER TABLE "DeliveryReceipt" ADD COLUMN batch text CHECK (batch IS NULL OR batch ~ '^T[0-9]{5,}$');
CREATE INDEX "DeliveryReceipt_batch_idx" ON "DeliveryReceipt"(batch) WHERE batch IS NOT NULL;
-- The money received when the trader receipt was made.
ALTER TABLE "DuePayment" ADD COLUMN batch text CHECK (batch IS NULL OR batch ~ '^T[0-9]{5,}$');
CREATE INDEX "DuePayment_batch_idx" ON "DuePayment"(batch) WHERE batch IS NOT NULL;
COMMIT;
