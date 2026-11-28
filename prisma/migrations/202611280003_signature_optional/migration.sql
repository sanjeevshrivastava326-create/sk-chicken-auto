BEGIN;
-- The owner asked to remove the signature step: a receipt no longer needs a
-- shop signature or a "signed by" name. Older receipts keep theirs.
ALTER TABLE "DeliveryReceipt" DROP CONSTRAINT "DeliveryReceipt_signed_check";
ALTER TABLE "DeliveryReceipt" DROP CONSTRAINT "DeliveryReceipt_signedBy_check";
ALTER TABLE "DeliveryReceipt" ADD CONSTRAINT "DeliveryReceipt_signedBy_check" CHECK(length("signedBy")<=80);
ALTER TABLE "DeliveryReceipt" ALTER COLUMN "signedBy" SET DEFAULT '';
COMMIT;
