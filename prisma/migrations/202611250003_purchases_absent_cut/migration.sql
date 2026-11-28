BEGIN;
-- Chicken bought from suppliers (for profit and shrinkage), and a fixed cut
-- per absent day for each staff member.

CREATE TABLE "BookPurchase"(
 id text PRIMARY KEY,
 number text NOT NULL UNIQUE CHECK(number ~ '^B[0-9]{5,}$'),
 "requestId" text NOT NULL UNIQUE,
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 supplier text NOT NULL CHECK(length(trim(supplier)) BETWEEN 2 AND 100),
 kg numeric(18,3) NOT NULL CHECK(kg>0),
 birds integer CHECK(birds IS NULL OR birds>0),
 rate numeric(18,2) NOT NULL CHECK(rate>0),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 cash numeric(18,2) NOT NULL DEFAULT 0 CHECK(cash>=0),
 upi numeric(18,2) NOT NULL DEFAULT 0 CHECK(upi>=0),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(cash+upi<=amount),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "BookPurchase_date_idx" ON "BookPurchase"(date);

ALTER TABLE "Staff" ADD COLUMN "absentCut" numeric(18,2) NOT NULL DEFAULT 0 CHECK("absentCut">=0);

GRANT SELECT,INSERT ON "BookPurchase" TO skchicken_runtime;
GRANT UPDATE("cancelledAt","cancelledBy","cancelReason") ON "BookPurchase" TO skchicken_runtime;
GRANT UPDATE("absentCut") ON "Staff" TO skchicken_runtime;
COMMIT;
