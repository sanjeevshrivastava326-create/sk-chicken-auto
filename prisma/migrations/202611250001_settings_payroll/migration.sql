BEGIN;
-- Receipt settings (one row), vehicle numbers, and simple payroll: staff,
-- absences, and salary entries (advance, deduction, bonus, payment).
-- Rows are never deleted; mistakes are cancelled with a reason by the owner.

CREATE TABLE "BusinessSetting"(
 id text PRIMARY KEY CHECK(id='main'),
 "businessName" text NOT NULL CHECK(length(trim("businessName")) BETWEEN 1 AND 100),
 address text NOT NULL DEFAULT '' CHECK(length(address)<=300),
 phone text NOT NULL DEFAULT '' CHECK(length(phone)<=40),
 "upiId" text NOT NULL DEFAULT '' CHECK("upiId"='' OR "upiId" ~ '^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$'),
 "upiName" text NOT NULL DEFAULT '' CHECK(length("upiName")<=100),
 "bankName" text NOT NULL DEFAULT '' CHECK(length("bankName")<=100),
 "accountName" text NOT NULL DEFAULT '' CHECK(length("accountName")<=100),
 "accountNumber" text NOT NULL DEFAULT '' CHECK("accountNumber"='' OR "accountNumber" ~ '^[0-9]{6,20}$'),
 ifsc text NOT NULL DEFAULT '' CHECK(ifsc='' OR ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
 "showBank" boolean NOT NULL DEFAULT true,
 "showUpiQr" boolean NOT NULL DEFAULT true,
 footer text NOT NULL DEFAULT '' CHECK(length(footer)<=500),
 theme text NOT NULL DEFAULT 'red' CHECK(theme IN ('red','green','blue','orange','black')),
 "updatedBy" text REFERENCES "User"(id),
 "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE "User" ADD COLUMN "vehicleNumber" text NOT NULL DEFAULT '' CHECK(length("vehicleNumber")<=20);
ALTER TABLE "DeliveryReceipt" ADD COLUMN vehicle text NOT NULL DEFAULT '' CHECK(length(vehicle)<=20);

CREATE TABLE "Staff"(
 id text PRIMARY KEY,
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 2 AND 100),
 role text NOT NULL CHECK(role IN ('DRIVER','CLEANER','HELPER','CUTTER','OTHER')),
 mobile text NOT NULL DEFAULT '' CHECK(mobile='' OR mobile ~ '^\+?[0-9]{10,15}$'),
 "monthlySalary" numeric(18,2) NOT NULL CHECK("monthlySalary">=0),
 "joinedOn" text NOT NULL CHECK("joinedOn"~'^\d{4}-\d{2}-\d{2}$' AND "joinedOn"::date::text="joinedOn"),
 "userId" text UNIQUE REFERENCES "User"(id),
 active boolean NOT NULL DEFAULT true,
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Everyone is present unless the owner marks them absent for a day.
CREATE TABLE "StaffAbsence"(
 id text PRIMARY KEY,
 "staffId" text NOT NULL REFERENCES "Staff"(id),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL))
);
CREATE UNIQUE INDEX "StaffAbsence_active_key" ON "StaffAbsence"("staffId",date) WHERE "cancelledAt" IS NULL;
CREATE INDEX "StaffAbsence_date_idx" ON "StaffAbsence"(date);

CREATE TABLE "SalaryEntry"(
 id text PRIMARY KEY,
 "requestId" text NOT NULL UNIQUE,
 "staffId" text NOT NULL REFERENCES "Staff"(id),
 kind text NOT NULL CHECK(kind IN ('ADVANCE','DEDUCTION','BONUS','PAYMENT')),
 amount numeric(18,2) NOT NULL CHECK(amount>0),
 date text NOT NULL CHECK(date~'^\d{4}-\d{2}-\d{2}$' AND date::date::text=date),
 month text NOT NULL CHECK(month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
 "actorId" text NOT NULL REFERENCES "User"(id),
 "cancelledAt" timestamp(3),
 "cancelledBy" text REFERENCES "User"(id),
 "cancelReason" text NOT NULL DEFAULT '',
 "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CHECK(kind<>'DEDUCTION' OR length(trim(note))>=3),
 CHECK(("cancelledAt" IS NULL)=("cancelledBy" IS NULL)),
 CHECK("cancelledAt" IS NULL OR length(trim("cancelReason"))>=3)
);
CREATE INDEX "SalaryEntry_staff_idx" ON "SalaryEntry"("staffId",month);

GRANT SELECT,INSERT,UPDATE ON "BusinessSetting" TO skchicken_runtime;
GRANT UPDATE("vehicleNumber") ON "User" TO skchicken_runtime;
GRANT SELECT,INSERT ON "Staff","StaffAbsence","SalaryEntry" TO skchicken_runtime;
GRANT UPDATE(name,role,mobile,"monthlySalary","joinedOn","userId",active,"updatedAt") ON "Staff" TO skchicken_runtime;
GRANT UPDATE("cancelledAt","cancelledBy") ON "StaffAbsence" TO skchicken_runtime;
GRANT UPDATE("cancelledAt","cancelledBy","cancelReason") ON "SalaryEntry" TO skchicken_runtime;
COMMIT;
