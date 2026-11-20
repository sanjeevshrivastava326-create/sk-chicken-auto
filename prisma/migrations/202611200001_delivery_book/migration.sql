BEGIN;
-- Simple delivery book: signed delivery receipts, shop rates and dues, later
-- payments of dues, driver expenses, driver advances and cash handovers.
-- Rows are never deleted; mistakes are cancelled with a reason by the owner.

ALTER TABLE "Customer" ADD COLUMN "openingDue" numeric(18,2) NOT NULL DEFAULT 0 CHECK("openingDue">=0);

CREATE TABLE "ShopRate"(
 id text PRIMARY KEY,
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 rate numeric(18,2) NOT NULL CHECK(rate>0),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "ShopRate_customer_idx" ON "ShopRate"("customerId","createdAt");

CREATE TABLE "DeliveryReceipt"(
 id text PRIMARY KEY,
 number text NOT NULL UNIQUE CHECK(number ~ '^R[0-9]{5,}$'),
 "requestId" text NOT NULL UNIQUE,
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 "driverId" text NOT NULL REFERENCES "User"(id),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 kg numeric(18,3) NOT NULL CHECK(kg>0),
 rate numeric(18,2) NOT NULL CHECK(rate>0),
 "shopRate" numeric(18,2) CHECK("shopRate">0),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 cash numeric(18,2) NOT NULL CHECK(cash>=0),
 upi numeric(18,2) NOT NULL CHECK(upi>=0),
 "upiRef" text NOT NULL DEFAULT '' CHECK(length("upiRef")<=60),
 signature text NOT NULL CHECK(signature LIKE 'data:image/png;base64,%' AND length(signature) BETWEEN 200 AND 400000),
 "signedBy" text NOT NULL CHECK(length(trim("signedBy")) BETWEEN 1 AND 80),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 "confirmedAt" timestamp(3),
 "confirmedVia" text CHECK("confirmedVia" IN ('LINK','WHATSAPP')),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(cash+upi<=amount),
 CHECK(("confirmedAt" IS NULL)=("confirmedVia" IS NULL)),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "DeliveryReceipt_date_idx" ON "DeliveryReceipt"(date);
CREATE INDEX "DeliveryReceipt_customer_idx" ON "DeliveryReceipt"("customerId",date);
CREATE INDEX "DeliveryReceipt_driver_idx" ON "DeliveryReceipt"("driverId",date);

CREATE TABLE "DuePayment"(
 id text PRIMARY KEY,
 number text NOT NULL UNIQUE CHECK(number ~ '^P[0-9]{5,}$'),
 "requestId" text NOT NULL UNIQUE,
 "customerId" text NOT NULL REFERENCES "Customer"(id),
 "collectorId" text NOT NULL REFERENCES "User"(id),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 cash numeric(18,2) NOT NULL CHECK(cash>=0),
 upi numeric(18,2) NOT NULL CHECK(upi>=0),
 "upiRef" text NOT NULL DEFAULT '' CHECK(length("upiRef")<=60),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(cash+upi>0),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "DuePayment_customer_idx" ON "DuePayment"("customerId",date);
CREATE INDEX "DuePayment_collector_idx" ON "DuePayment"("collectorId",date);

CREATE TABLE "DriverExpense"(
 id text PRIMARY KEY,
 "requestId" text NOT NULL UNIQUE,
 "driverId" text NOT NULL REFERENCES "User"(id),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 category text NOT NULL CHECK(category IN ('PETROL','FOOD','TOLL','REPAIR','OTHER')),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 photo text CHECK(photo IS NULL OR (photo ~ '^data:image/(jpeg|png|webp);base64,' AND length(photo)<=700000)),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "DriverExpense_driver_idx" ON "DriverExpense"("driverId",date);
CREATE INDEX "DriverExpense_date_idx" ON "DriverExpense"(date);

-- ADVANCE: owner gives the driver cash. HANDOVER: driver gives cash to the owner,
-- counted once the owner confirms it.
CREATE TABLE "DriverCash"(
 id text PRIMARY KEY,
 "requestId" text NOT NULL UNIQUE,
 "driverId" text NOT NULL REFERENCES "User"(id),
 kind text NOT NULL CHECK(kind IN ('ADVANCE','HANDOVER')),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "confirmedAt" timestamp(3),
 "confirmedBy" text REFERENCES "User"(id),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(("confirmedAt" IS NULL)=("confirmedBy" IS NULL)),
 CHECK(kind='HANDOVER' OR "confirmedAt" IS NOT NULL),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "DriverCash_driver_idx" ON "DriverCash"("driverId",date);

-- Delivery receipts are a new WhatsApp message type.
ALTER TABLE "WhatsAppTemplate" DROP CONSTRAINT "WhatsAppTemplate_kind_check";
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_kind_check" CHECK(kind IN ('ORDER_CONFIRMATION','INVOICE_NOTIFICATION','PAYMENT_CONFIRMATION','OUTSTANDING_REMINDER','DELIVERY_NOTIFICATION','CUSTOMER_STATEMENT','PAYMENT_LINK','DELIVERY_RECEIPT'));
ALTER TABLE "NotificationOutbox" DROP CONSTRAINT "NotificationOutbox_kind_check";
ALTER TABLE "NotificationOutbox" ADD CONSTRAINT "NotificationOutbox_kind_check" CHECK(kind IN ('ORDER_CONFIRMATION','INVOICE_NOTIFICATION','PAYMENT_CONFIRMATION','OUTSTANDING_REMINDER','DELIVERY_NOTIFICATION','CUSTOMER_STATEMENT','PAYMENT_LINK','DELIVERY_RECEIPT'));

-- Runtime access: insert and read; later changes only to confirmation and
-- cancellation columns.
GRANT SELECT,INSERT ON "ShopRate","DeliveryReceipt","DuePayment","DriverExpense","DriverCash" TO skchicken_runtime;
GRANT UPDATE("confirmedAt","confirmedVia","cancelledAt","cancelledBy","cancelReason") ON "DeliveryReceipt" TO skchicken_runtime;
GRANT UPDATE("cancelledAt","cancelledBy","cancelReason") ON "DuePayment","DriverExpense" TO skchicken_runtime;
GRANT UPDATE("confirmedAt","confirmedBy","cancelledAt","cancelledBy","cancelReason") ON "DriverCash" TO skchicken_runtime;
COMMIT;
