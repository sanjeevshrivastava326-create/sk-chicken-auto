BEGIN;
-- Traders: one buyer who takes chicken for several shops. Each shop still
-- gets its own receipts; the trader gets one combined bill and pays once.
CREATE TABLE "Trader"(
 id text PRIMARY KEY,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 100),
 mobile text NOT NULL CHECK(mobile ~ '^\+?[0-9]{10,15}$'),
 whatsapp text CHECK(whatsapp IS NULL OR whatsapp ~ '^\+?[0-9]{10,15}$'),
 "weeklyBill" boolean NOT NULL DEFAULT false,
 active boolean NOT NULL DEFAULT true,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
GRANT SELECT,INSERT,UPDATE ON "Trader" TO skchicken_runtime;
-- A shop may belong to a trader, and any party may be billed weekly.
ALTER TABLE "Customer" ADD COLUMN "traderId" text REFERENCES "Trader"(id);
ALTER TABLE "Customer" ADD COLUMN "weeklyBill" boolean NOT NULL DEFAULT false;
CREATE INDEX "Customer_traderId_idx" ON "Customer"("traderId");
COMMIT;
