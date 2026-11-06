# Phase 3C implementation

5 November 2026. Existing expenses preserved from46f85bb; closing checkpoint7a8e4cc. Development acceptance completed 5 November 2026; executed results are in progress/UAT and [evidence](evidence/phase3c/test-results.json). Phase4 is not implemented.

## Accounting basis

Existing FIFO lot movement costs and cumulative residual rounding remain authoritative. Posted SALES less COGS gives gross profit; posted OPEX reduces operating profit. Advances, collections, custody transfers and deposits never create revenue. Value-only credits reduce sales without releasing COGS; returned stock is not automatically a financial credit. Reports retain original postings and signed reversals at their posting dates. Financial inventory excludes unrecognised source movements. Profit is explicitly provisional pending accountant acceptance, especially inventory losses/adjustments and source recognition; operating profit excludes income tax, financing and depreciation. No final net-profit claim or invented tax policy.

## 3C.1 expenses and payables

Migration202611040005 adds versioned category policies, immutable expense revisions/events, private evidence, employee reimbursements and supplier disbursements. JournalLine.employeeId identifies employee payables separately from custodianId. Existing source recipes, finance lock, cash chronology and reservation controls are reused.

- Business expense: DrOPEX / CrCASH or BANK. Personal expense: DrOPEX / CrEMP_PAYABLE.
- Reimbursement: DrEMP_PAYABLE / CrCASH or BANK. Supplier payment: DrAP / CrCASH or BANK.
- DRAFT revisions preserve originals. SUBMITTED freezes edits/evidence. Independent APPROVED then POSTED; REJECTED is terminal. Posted corrections use linked Owner reversals. Active reimbursements must be reversed before reversing the expense.
- Categories default to Owner approval above INR0, with append-only configurable threshold versions. Creator/paid-by self-approval prohibited. Another independent Owner or a policy-authorised Accountant is required for an Owner's expense. New drafts/revisions must reference the current category policy (additive202611050003). Existing submitted evidence/policies remain immutable.
- Source date must equal Asia/Kolkata date of incurredAt. Driver/Sales own-paid entry only; bank funding and independent approvals restricted. No customer receipt changes from expense posting.
- Reimbursements and supplier payouts cannot exceed their source liabilities. Supplier payout chronology prevents later payable recognition funding an earlier payout (additive202611050002).
- Receipts: bounded PNG/JPEG/PDF, magic/type/filename/base64 validation, SHA256, private database storage. Authenticated creator/current paid-by or Owner/Accountant download only, attachment/nosniff/sandbox headers. No public evidence URLs. Malware scanning and retention policy require production validation.

Screens: /expenses/create, /expenses/history, /expenses/approvals, /expenses/driver, /expenses/reimbursements, /expenses/categories, /expenses/supplier-payments. Search/category/status filters and actionable validation; all writes through authenticated /api/expenses/commands.

## 3C.2 daily closing

Migration202611040006 adds ClosingSession, ClosingCount, ClosingEvent and ClosingAdjustment. Additive202611050001 fixes a trigger alias collision and requires explicit warning acknowledgement. All history is insert-only and runtime update/delete privileges are absent.

OPEN -> REVIEW -> CLOSED; Owner alone may REOPEN the latest closed date. Older closed dates remain protected. A reopening appends history; subsequent review/close captures a new snapshot. Closing/count/adjustment operations share the finance transaction lock and idempotency mechanism; event sequence rejects stale/concurrent decisions.

Cash per custodian = opening journal CASH before day + cash payments - posted cash expenses + other signed cash movements on day. Other movements include transfers/deposits/reversals/reimbursements/adjustments and are counted once. Independent denomination counts must match their declared counted amount; counter cannot be custodian. Snapshot contains expected/count amounts, account balances, blocking items and warnings. Pending expenses, unresolved handovers/deposits and missing/mismatched cash counts block closure. Pending digital receipts, historical billing holds and cash-difference suspense require explicit acknowledgement; they never become verified funds or invoice-ready deliveries.

Owner may authorise an evidenced current count difference into CASH_DIFF suspense with linked immutable source, never auto-write-off or customer payment reversal. Only one adjustment per count; stale counts rejected. New dated financial sources/journals and physical movements at or before a closed date are database-blocked. Corrections require controlled reopening or valid later-date linked reversals. No manipulation of earlier snapshots.

Mandatory scenario:5000 opening +25000 collections -2000 approved fuel -15000 verified deposit =13000 expected;12800 count creates200 shortage and blocks close. Authorised independent Owner suspense entry resolves physical custody while preserving customer receipt/advance amounts; future disposition remains subject to accounting policy.

Screen /closing and /api/closing enforce Owner/Accountant roles server-side; Driver cannot read company closure data. No cashier may independently verify their own cash.

## 3C.3 reports and exports

/reports is a role-scoped financial dashboard and report workspace. /api/reports authenticates and authorises JSON, CSV and PDF identically. Owner/Accountant see posted company reports; Driver/Sales dashboard omits company profit and limits collections/expenses/custody to self. Sales may see authorised invoice balances. Detailed existing invoice/payment/customer/supplier screens remain available.

25 report selections cover sales, collections, receivables/payables and ageing, custody, denomination observations, handovers, shortage/excess, deposits, expense categories, employee expenses/payables, inventory movements/valuation, gross/operating profit, closing history, exceptions, customer/product margins, trip/vehicle contribution and comparisons. Read transactions use repeatable-read snapshots. CSV exports all rows with spreadsheet-injection protection; PDF uses the existing isolated local Chrome renderer, escaping HTML, and caps output at500rows with a clear request to narrow filters. Export metadata includes date ranges, comparison dates, generation time, basis and provisional warnings.

Reports distinguish flows in range from balances as of end date. Asia/Kolkata boundaries are explicit. Today/week/month/custom periods compare equal elapsed days where possible; shorter prior months are clamped and both day counts displayed. Current periods are marked incomplete. Customer comparison includes posted sales, gross profit and separately labelled net receivable movement. Stock movements retain unit and source/destination buckets.

Invoice item costs drive customer/product/trip/vehicle margins. Credit revenue is allocated cumulatively to preserve paise. Only explicitly linked expenses reduce trip/vehicle contribution; unassigned costs remain visible. Customer/product margins do not invent overhead allocation. Supplier ageing is provisional oldest-debt-first using current terms, not accepted supplier-tax-bill ageing. Current lifecycle statuses for handovers/deposits are labelled; immutable closing snapshots preserve original closure evidence. Own employee dashboard uses current balances, explicitly labelled.

## Migrations, limitations and validation

22 additive migrations total;66 public tables, confirmed by the final fresh-migration/restore verifier. Original17 migration bytes and historicalH01/H02 records remain unchanged. Runtime uses least privilege; no credential rotation or production data changes. Scripts/provision-runtime includes new tables/views for future provisioning only.

The payout screen explicitly selects cash from the authenticated payer's custody or a bank account; it does not rely on async option defaults. Closing inputs wait for hydration and controls wait for a snapshot matching the selected date. Login native fallback explicitly POSTs, preventing credentials in URLs if JavaScript is unavailable. Report PDF warnings render as escaped list items rather than a raw array. These are regression fixes, not changes to posting permissions.

Final results are maintained in docs/evidence/phase3c, docs/UAT-Phase3.md and docs/progress.md. Unexecuted physical cash/bank/stock verification, real-device/printer checks, accountant policy acceptance, production security/load, malware/retention and pilot acceptance remain Not Tested. Development acceptance does not imply production readiness. No Phase4 integration activated.
