BEGIN;
-- Number of birds on a delivery receipt (optional), as on the owner's bill.
ALTER TABLE "DeliveryReceipt" ADD COLUMN birds integer CHECK(birds IS NULL OR birds BETWEEN 1 AND 1000000);
COMMIT;
