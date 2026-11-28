BEGIN;
-- Shop and other business expenses (rent, electricity, ice, bags, vehicle,
-- licences, miscellaneous...), separate from driver trip expenses. Counted
-- in profit. Rows are never deleted; mistakes are cancelled with a reason.
CREATE TABLE "BusinessExpense"(
 id text PRIMARY KEY,
 "requestId" text NOT NULL UNIQUE,
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 category text NOT NULL CHECK(length(trim(category)) BETWEEN 2 AND 40),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 "paidVia" text NOT NULL CHECK("paidVia" IN ('CASH','UPI','BANK')),
 vehicle text NOT NULL DEFAULT '' CHECK(length(vehicle)<=20),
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
CREATE INDEX "BusinessExpense_date_idx" ON "BusinessExpense"(date);
GRANT SELECT,INSERT ON "BusinessExpense" TO skchicken_runtime;
GRANT UPDATE("cancelledAt","cancelledBy","cancelReason") ON "BusinessExpense" TO skchicken_runtime;
COMMIT;
