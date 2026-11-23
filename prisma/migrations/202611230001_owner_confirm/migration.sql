BEGIN;
-- The owner can mark a receipt as confirmed by the shop (for example after a
-- phone call), recorded as confirmed via OWNER.
ALTER TABLE "DeliveryReceipt" DROP CONSTRAINT "DeliveryReceipt_confirmedVia_check";
ALTER TABLE "DeliveryReceipt" ADD CONSTRAINT "DeliveryReceipt_confirmedVia_check" CHECK("confirmedVia" IN ('LINK','WHATSAPP','OWNER'));
COMMIT;
