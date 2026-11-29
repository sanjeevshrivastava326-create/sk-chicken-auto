BEGIN;
-- UPI QR and bank details start switched off: they only make sense once the
-- owner has typed his UPI ID and account details.
ALTER TABLE "BusinessSetting" ALTER COLUMN "showBank" SET DEFAULT false;
ALTER TABLE "BusinessSetting" ALTER COLUMN "showUpiQr" SET DEFAULT false;
UPDATE "BusinessSetting" SET "showUpiQr" = false WHERE trim("upiId") = '';
UPDATE "BusinessSetting" SET "showBank" = false WHERE trim("accountNumber") = '' OR trim(ifsc) = '';
COMMIT;
