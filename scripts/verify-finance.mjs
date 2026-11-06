import "dotenv/config";
import pg from "pg";
import { mkdir, writeFile } from "node:fs/promises";
if (
  process.env.ALLOW_DEMO_SEED !== "true" ||
  process.env.NODE_ENV === "production" ||
  new URL(process.env.DATABASE_URL).hostname !== "127.0.0.1"
)
  throw Error("Disposable loopback verification only");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const evidenceDir =
  process.env.VERIFICATION_EVIDENCE_DIR ?? "docs/evidence/phase3";
if (!/^docs\/evidence\/[a-zA-Z0-9._-]+$/.test(evidenceDir))
  throw Error("Evidence must stay under docs/evidence");
const checks = [];
async function zero(name, sql) {
  const rows = (await c.query(sql)).rows;
  checks.push({ name, pass: rows.length === 0, violations: rows });
}
try {
  await c.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await zero(
    "Every posted journal balances",
    `SELECT "entryId",sum(debit-credit)::text difference FROM "JournalLine" GROUP BY "entryId" HAVING sum(debit-credit)<>0`,
  );
  await zero(
    "Every journal matches its authoritative source and account/party recipe",
    `WITH expected AS (SELECT j.id,e.code,COALESCE(e.customer,'') customer,COALESCE(e.supplier,'') supplier,COALESCE(e.custodian,'') custodian,COALESCE(e.bank,'') bank,COALESCE(e.employee,'') employee,sum(e.amount) amount FROM "JournalEntry" j CROSS JOIN LATERAL finance_expected_postings(j.id) e GROUP BY 1,2,3,4,5,6,7), actual AS (SELECT "entryId" id,"accountCode" code,COALESCE("customerId",'') customer,COALESCE("supplierId",'') supplier,COALESCE("custodianId",'') custodian,COALESCE("bankAccountId",'') bank,COALESCE("employeeId",'') employee,sum(debit-credit) amount FROM "JournalLine" GROUP BY 1,2,3,4,5,6,7) SELECT COALESCE(e.id,a.id) id FROM expected e FULL JOIN actual a USING(id,code,customer,supplier,custodian,bank,employee) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)`,
  );
  await zero(
    "No journal without a business source",
    `SELECT j.id FROM "JournalEntry" j WHERE NOT EXISTS(SELECT 1 FROM finance_expected_postings(j.id))`,
  );
  await zero(
    "No duplicate active recognition for a stock lot",
    `SELECT r."lotId" FROM "InventoryRecognition" r WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" rev WHERE rev."reversalOf"=r."journalId") GROUP BY 1 HAVING count(*)>1`,
  );
  await zero(
    "Active invoice quantities remain within verified delivery quantities",
    `SELECT a."deliveryId" FROM "ActiveInvoiceItems" a JOIN "DeliveryBillingReadiness" b ON b."deliveryId"=a."deliveryId" GROUP BY a."deliveryId",b."invoiceReady",b."authoritativeDelivered" HAVING NOT b."invoiceReady" OR sum(a.quantity)>b."authoritativeDelivered"`,
  );
  await zero(
    "Customer receivable subledger agrees with invoices, credits and controlled openings",
    `WITH docs AS (SELECT i."customerId" customer,sum(l.net+l.cgst+l.sgst+l.igst+l.cess) amount FROM "Invoice" i JOIN "InvoiceItem" l ON l."invoiceId"=i.id WHERE i.status='POSTED' AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=i."journalId") GROUP BY 1 UNION ALL SELECT i."customerId",-sum(n.net+n.cgst+n.sgst+n.igst+n.cess) FROM "CreditNote" n JOIN "Invoice" i ON i.id=n."invoiceId" WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=n."journalId") GROUP BY 1 UNION ALL SELECT "customerId",CASE WHEN side='DEBIT' THEN amount ELSE -amount END FROM "OpeningBalance" o WHERE "customerId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=o."journalId") UNION ALL SELECT i."customerId",-a.amount FROM "ActiveAllocations" a JOIN "Invoice" i ON i.id=a."invoiceId"), expected AS (SELECT customer,sum(amount) amount FROM docs GROUP BY 1), actual AS (SELECT "customerId" customer,sum(debit-credit) amount FROM "JournalLine" WHERE "accountCode"='AR' GROUP BY 1) SELECT COALESCE(e.customer,a.customer) customer FROM expected e FULL JOIN actual a USING(customer) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)`,
  );
  await zero(
    "Supplier payable subledger agrees with source costs and controlled openings",
    `WITH docs AS (SELECT r."supplierId" supplier,r.amount FROM "InventoryRecognition" r WHERE r."supplierId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId") UNION ALL SELECT "supplierId",CASE WHEN side='CREDIT' THEN amount ELSE -amount END FROM "OpeningBalance" o WHERE "supplierId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=o."journalId") UNION ALL SELECT "supplierId",-amount FROM "SupplierSettlement" s WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" r WHERE r."reversalOf"=s."journalId")), expected AS (SELECT supplier,sum(amount) amount FROM docs GROUP BY 1), actual AS (SELECT "supplierId" supplier,sum(credit-debit) amount FROM "JournalLine" WHERE "accountCode"='AP' GROUP BY 1) SELECT COALESCE(e.supplier,a.supplier) supplier FROM expected e FULL JOIN actual a USING(supplier) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)`,
  );
  const inventory = (
    await c.query(
      `SELECT (SELECT COALESCE(sum(r.amount),0) FROM "InventoryRecognition" r WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId"))-(SELECT COALESCE(sum(cost),0) FROM "ActiveInvoiceItems")=(SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "accountCode"='INVENTORY') AS pass`,
    )
  ).rows[0];
  checks.push({
    name: "Recognised inventory minus invoiced COGS equals financial inventory",
    pass: inventory.pass,
  });
  const role = (
    await c.query(
      `SELECT current_user name,rolsuper,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user`,
    )
  ).rows[0];
  checks.push({
    name: "Restricted financial runtime identity",
    pass: !role.rolsuper && !role.rolcreatedb && !role.rolcreaterole,
  });
  const permissions = (
    await c.query(
      `SELECT has_table_privilege(current_user,'"JournalEntry"','UPDATE') AS edit_header,has_table_privilege(current_user,'"JournalLine"','UPDATE') AS edit_lines,has_table_privilege(current_user,'"Invoice"','DELETE') AS delete_invoice,has_table_privilege(current_user,'"LedgerAccount"','INSERT') AS create_account`,
    )
  ).rows[0];
  checks.push({
    name: "Runtime cannot mutate journals, delete invoices or invent accounts",
    pass: Object.values(permissions).every((v) => !v),
  });
  await zero(
    "Customer advances reconcile to verified unallocated payments",
    `WITH expected AS (SELECT "customerId" customer,sum(CASE WHEN status='VERIFIED' THEN amount-allocated-refunded ELSE 0 END) amount FROM "PaymentBalances" GROUP BY 1), actual AS (SELECT "customerId" customer,sum(credit-debit) amount FROM "JournalLine" WHERE "accountCode"='ADVANCE' GROUP BY 1) SELECT COALESCE(e.customer,a.customer) customer FROM expected e FULL JOIN actual a USING(customer) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)`,
  );
  await zero(
    "Payment allocations and refunds remain within verified funds",
    `SELECT id FROM "PaymentBalances" WHERE allocated+refunded>CASE WHEN status='VERIFIED' THEN amount ELSE 0 END OR allocated<0 OR refunded<0`,
  );
  await zero(
    "Invoice allocations and credits bounded by active invoice",
    `SELECT id FROM "InvoiceBalances" WHERE paid+credited>total OR (paid<>0 AND (status<>'POSTED' OR reversed))`,
  );
  await zero(
    "Cash and bank balances and custody reservations nonnegative",
    `SELECT "accountCode",COALESCE("custodianId","bankAccountId") party FROM "JournalLine" WHERE "accountCode" IN ('CASH','BANK') GROUP BY 1,2 HAVING sum(debit-credit)<0 UNION ALL SELECT 'RESERVED',id FROM "User" WHERE cash_available(id)<0`,
  );
  await zero(
    "Original receipt cash counts agree",
    `SELECT id FROM "Payment" WHERE method='CASH' AND cash_count(denominations)<>amount`,
  );
  await zero(
    "Digital decisions have independent verifiers",
    `SELECT d.id FROM "PaymentDecision" d JOIN "Payment" p ON p.id=d."paymentId" WHERE p.method<>'CASH' AND d."actorId"=p."collectorId"`,
  );
  await zero(
    "Handover approvals remain independent of sender",
    `SELECT r.id FROM "CashReview" r JOIN "CashTransfer" t ON t.id=r."transferId" WHERE r.decision IN ('COUNT','APPROVE') AND r."actorId"=t."fromId"`,
  );
  await zero(
    "New payment and custody history is not editable by runtime",
    `SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename IN ('Payment','PaymentDecision','PaymentAllocation','PaymentRefund','CashTransfer','CashReview','CashDenomination','BankAccount') AND (has_table_privilege(current_user,quote_ident(tablename),'UPDATE') OR has_table_privilege(current_user,quote_ident(tablename),'DELETE'))`,
  );
  await zero(
    "Employee liabilities match posted personal expenses less reimbursements",
    `WITH sources AS(SELECT e."paidById" employee,e.amount FROM "ExpenseState" e WHERE e.source='PERSONAL' AND e.status='POSTED' UNION ALL SELECT e."paidById",-r.amount FROM "EmployeeReimbursement" r JOIN "ExpenseState" e ON e.id=r."expenseId" WHERE NOT EXISTS(SELECT 1 FROM "JournalEntry" j WHERE j."reversalOf"=r."journalId")), expected AS(SELECT employee,sum(amount) amount FROM sources GROUP BY 1),actual AS(SELECT "employeeId" employee,sum(credit-debit) amount FROM "JournalLine" WHERE "accountCode"='EMP_PAYABLE' GROUP BY 1) SELECT COALESCE(e.employee,a.employee) employee FROM expected e FULL JOIN actual a USING(employee) WHERE COALESCE(e.amount,0)<>COALESCE(a.amount,0)`,
  );
  await zero(
    "Expense OPEX agrees with active immutable posting sources",
    `SELECT 1 WHERE (SELECT COALESCE(sum(amount),0) FROM "ExpenseState" WHERE status='POSTED')<>(SELECT COALESCE(sum(debit-credit),0) FROM "JournalLine" WHERE "accountCode"='OPEX')`,
  );
  await zero(
    "Closed snapshots have no blockers and acknowledged warnings",
    `SELECT id FROM "ClosingEvent" WHERE action='CLOSED' AND (jsonb_array_length(snapshot->'blockers')<>0 OR NOT "acknowledgeWarnings")`,
  );
  await zero(
    "Expense and closing history not mutable by runtime",
    `SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename IN ('Expense','ExpenseRevision','ExpenseEvent','ExpenseAttachment','EmployeeReimbursement','SupplierSettlement','ClosingSession','ClosingCount','ClosingEvent','ClosingAdjustment') AND (has_table_privilege(current_user,quote_ident(tablename),'UPDATE') OR has_table_privilege(current_user,quote_ident(tablename),'DELETE'))`,
  );
  const totals = (
    await c.query(
      `SELECT count(*)::int lines,COALESCE(sum(debit),0)::text debit,COALESCE(sum(credit),0)::text credit FROM "JournalLine"`,
    )
  ).rows[0];
  const earlierFixtures = (
    await c.query(
      `SELECT count(*)::int count FROM "Invoice" WHERE status='POSTED' AND "postingEvidence" IS NULL`,
    )
  ).rows[0];
  const knownHolds = (
    await c.query(
      `SELECT "deliveryId","invoiceReady","authoritativeDelivered" FROM "DeliveryBillingReadiness" WHERE "deliveryId" IN ('cmvuw88as003dqk7gm4woazyz',(SELECT "deliveryId" FROM "DeliveryDiscrepancy" WHERE id='cmvuw882z000zqk7gjocx2i14'))`,
    )
  ).rows;
  checks.push({
    name: "Original historical audit fixtures remain billing-blocked",
    pass:
      knownHolds.length === 2 &&
      knownHolds.every(
        (r) => !r.invoiceReady && r.authoritativeDelivered === null,
      ),
  });
  await c.query("ROLLBACK");
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(
    evidenceDir + "/finance-database.json",
    JSON.stringify(
      {
        executedAt: new Date().toISOString(),
        role,
        permissions,
        checks,
        totals,
        knownHolds,
        preEvidenceMigrationSyntheticInvoices: earlierFixtures.count,
        scope:
          "Phase 3A/3B synthetic local accounting; expense/closing/reporting implemented; production acceptance pending",
      },
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify(
      {
        passed: checks.filter((x) => x.pass).length,
        failed: checks.filter((x) => !x.pass),
        totals,
        preEvidenceMigrationSyntheticInvoices: earlierFixtures.count,
      },
      null,
      2,
    ),
  );
  if (checks.some((x) => !x.pass)) process.exitCode = 1;
} finally {
  await c.end();
}
