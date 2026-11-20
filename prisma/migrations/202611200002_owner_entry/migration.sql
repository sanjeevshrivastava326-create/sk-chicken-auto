BEGIN;
-- The owner can enter receipts and due payments for a driver, including from
-- the paper receipt book: such a receipt may be marked "signed on paper"
-- (optionally with a photo of the paper) instead of a finger signature.
ALTER TABLE "DeliveryReceipt" ALTER COLUMN signature DROP NOT NULL;
ALTER TABLE "DeliveryReceipt" ADD COLUMN "paperSigned" boolean NOT NULL DEFAULT false;
ALTER TABLE "DeliveryReceipt" ADD COLUMN "paperPhoto" text CHECK("paperPhoto" IS NULL OR ("paperPhoto" ~ '^data:image/(jpeg|png|webp);base64,' AND length("paperPhoto")<=700000));
ALTER TABLE "DeliveryReceipt" ADD COLUMN "enteredBy" text REFERENCES "User"(id);
ALTER TABLE "DeliveryReceipt" ADD CONSTRAINT "DeliveryReceipt_signed_check" CHECK(signature IS NOT NULL OR "paperSigned");
ALTER TABLE "DuePayment" ADD COLUMN "enteredBy" text REFERENCES "User"(id);
COMMIT;
