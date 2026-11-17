import "dotenv/config";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { parse } from "dotenv";
import pg from "pg";
const admin = existsSync(".env.admin")
  ? parse(readFileSync(".env.admin")).MIGRATION_DATABASE_URL
  : process.env.DATABASE_URL;
if (!admin) throw Error("Migration/admin connection required");
const url = new URL(admin);
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw Error("Use your deployment secret manager for remote provisioning");
const password = randomBytes(32).toString("hex");
const c = new pg.Client({ connectionString: admin });
await c.connect();
try {
  await c.query("BEGIN");
  const found = await c.query(
    "SELECT 1 FROM pg_roles WHERE rolname='skchicken_runtime'",
  );
  if (!found.rowCount) await c.query("CREATE ROLE skchicken_runtime LOGIN");
  await c.query(
    `ALTER ROLE skchicken_runtime WITH LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
  );
  const memberships = await c.query(
    "SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='skchicken_runtime')",
  );
  if (memberships.rowCount)
    throw Error(
      "Runtime role has unexpected role memberships; review before provisioning",
    );
  const quote = (s) => '"' + s.replaceAll('"', '""') + '"';
  const database = (await c.query("SELECT current_database() AS name")).rows[0]
    .name;
  await c.query(
    `REVOKE CREATE, TEMPORARY ON DATABASE ${quote(database)} FROM PUBLIC`,
  );
  await c.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC");
  await c.query(
    `GRANT CONNECT ON DATABASE ${quote(database)} TO skchicken_runtime`,
  );
  await c.query("GRANT USAGE ON SCHEMA public TO skchicken_runtime");
  // Later migrations (Phase 3B onward) grant their own least-privilege access to
  // this role. Capture those table/column grants before the reset so re-running
  // provisioning (fresh installs, credential rotation) does not silently strip them.
  const migrationGrants = (
    await c.query(
      `SELECT format('GRANT %s ON %I TO skchicken_runtime', a.privilege_type, c.relname) AS sql
         FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace,
              aclexplode(c.relacl) a
        WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole
       UNION ALL
       SELECT format('GRANT %s(%I) ON %I TO skchicken_runtime', a.privilege_type, t.attname, c.relname)
         FROM pg_attribute t JOIN pg_class c ON c.oid=t.attrelid
              JOIN pg_namespace n ON n.oid=c.relnamespace,
              aclexplode(t.attacl) a
        WHERE n.nspname='public' AND a.grantee='skchicken_runtime'::regrole`,
    )
  ).rows.map((r) => r.sql);
  await c.query(
    "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM skchicken_runtime",
  );
  const all = [
    "User",
    "Account",
    "Session",
    "Verification",
    "RateLimit",
    "AuditLog",
    "DemoSnapshot",
    "Customer",
    "CustomerAddress",
    "Supplier",
    "SupplierProduct",
    "Product",
    "CustomerRate",
    "RateHistory",
    "SalesOrder",
    "SalesOrderItem",
    "OrderHistory",
    "Purchase",
    "PurchaseItem",
    "PurchaseHistory",
    "GoodsReceipt",
    "StockLot",
    "StockMovement",
    "StockReservation",
    "Trip",
    "Dispatch",
    "DispatchItem",
    "DeliveryConfirmation",
    "DeliveryDiscrepancy",
    "TradingOperation",
    "HistoricalException",
    "ExceptionReview",
    "TradingLock",
    "CashTransfer",
    "CashReview",
    "ClosingSession",
    "ClosingCount",
    "ClosingEvent",
    "ClosingAdjustment",
    "ExpenseCategory",
    "Expense",
    "ExpenseRevision",
    "ExpenseEvent",
    "ExpenseAttachment",
    "EmployeeReimbursement",
    "SupplierSettlement",
    "BankAccount",
    "CashDenomination",
    "Payment",
    "PaymentDecision",
    "PaymentAllocation",
    "PaymentRefund",
    "BillingProfile",
    "TaxConfiguration",
    "Invoice",
    "InvoiceItem",
    "JournalEntry",
    "JournalLine",
    "InventoryRecognition",
    "OpeningBalance",
    "CreditNote",
    "FinancialOperation",
    "InvoiceSequence",
  ];
  await c.query(
    `GRANT SELECT, INSERT ON ${all.map(quote).join(",")} TO skchicken_runtime`,
  );
  await c.query(
    'GRANT SELECT ON "HistoricalProvenance","HistoricalExceptionCandidates","DeliveryBillingReadiness" TO skchicken_runtime',
  );
  await c.query(
    'GRANT UPDATE(id) ON "HistoricalException" TO skchicken_runtime',
  );
  await c.query(
    'GRANT SELECT ON "LedgerAccount","ActiveInvoiceItems" TO skchicken_runtime',
  );
  await c.query(
    'GRANT UPDATE(value) ON "InvoiceSequence" TO skchicken_runtime',
  );
  await c.query(
    'GRANT UPDATE(status,number,"postedAt","journalId","postingEvidence") ON "Invoice" TO skchicken_runtime',
  );
  await c.query('GRANT UPDATE(cost) ON "InvoiceItem" TO skchicken_runtime');
  await c.query(
    'GRANT SELECT ON "ClosingState","ExpenseState","CashTransferState","ActiveAllocations","PaymentBalances","InvoiceBalances" TO skchicken_runtime',
  );
  const mutable = [
    "User",
    "Account",
    "Session",
    "Verification",
    "RateLimit",
    "DemoSnapshot",
    "Customer",
    "CustomerAddress",
    "Supplier",
    "SupplierProduct",
    "Product",
    "CustomerRate",
    "SalesOrder",
    "SalesOrderItem",
    "Purchase",
    "PurchaseItem",
    "StockReservation",
    "Trip",
    "Dispatch",
    "DispatchItem",
    "DeliveryDiscrepancy",
    "TradingLock",
  ];
  await c.query(
    `GRANT UPDATE ON ${mutable.map(quote).join(",")} TO skchicken_runtime`,
  );
  await c.query('GRANT UPDATE (id) ON "StockLot" TO skchicken_runtime');
  await c.query(
    'GRANT DELETE ON "Session","Verification","RateLimit","SupplierProduct" TO skchicken_runtime',
  );
  for (const sql of migrationGrants) await c.query(sql);
  await c.query("COMMIT");
  writeFileSync(
    ".env.admin",
    "MIGRATION_DATABASE_URL=" +
      JSON.stringify(admin) +
      "\n" +
      (process.env.POSTGRES_PASSWORD
        ? "POSTGRES_PASSWORD=" +
          JSON.stringify(process.env.POSTGRES_PASSWORD) +
          "\n"
        : existsSync(".env.admin")
          ? (readFileSync(".env.admin", "utf8").match(
              /^POSTGRES_PASSWORD=.*$/m,
            )?.[0] ?? "") + "\n"
          : ""),
  );
  url.username = "skchicken_runtime";
  url.password = password;
  let env = readFileSync(".env", "utf8");
  env = env.replace(
    /^DATABASE_URL=.*$/m,
    "DATABASE_URL=" + JSON.stringify(url.href),
  );
  env = env.replace(
    /^(MIGRATION_DATABASE_URL|POSTGRES_PASSWORD)=.*\r?\n?/gm,
    "",
  );
  writeFileSync(".env", env);
  console.log(
    "Runtime role provisioned without superuser, DDL, TRUNCATE or historical mutation grants. Admin URL stored only in ignored .env.admin.",
  );
} catch (e) {
  await c.query("ROLLBACK");
  throw e;
} finally {
  await c.end();
}
