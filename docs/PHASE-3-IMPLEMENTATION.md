# Phase 3C continuation - 5 November 2026

Expense management, daily closing, financial reporting and exports now extend the existing journals and custody services. See [Phase3C implementation](PHASE-3C-IMPLEMENTATION.md) for the current accounting policies, five additive migrations, state transitions, role controls and limitations. Final executed acceptance is maintained in [progress](progress.md) and [UAT](UAT-Phase3.md); earlier dated completion statements below refer only to their phases. No live Phase4 service is activated.

# Phase 3B implementation - payments and cash custody

4 November 2026. Extends Phase 3A checkpoint `230b34f` and 3B.1 checkpoint `a0884df`. Phase 3C and live Phase 4 integrations remain unimplemented. Phase 3B is complete for development acceptance (172 automated cases pass); not production-ready. Current verification and acceptance are in [progress](progress.md) and [UAT](UAT-Phase3.md). Earlier Phase 3A narrative below is retained as historical scope.

## Implemented interfaces and services

`/payments/collect`, `history`, `allocations`, `cash-count`, `driver`, `handover`, `verification`, `discrepancies`, `advances`, `digital`, `custody`, `deposits`, `reconciliation`, `settings`. Shared responsive forms show pending/saved/error states, confirmation prompts, stable retry IDs and live decimal-safe denomination totals. Customer and invoice history show verified allocations, outstanding, advances and linked reversals. API reads enforce scope, including PDF receipts; commands use the existing atomic audited finance transaction service.

Cash, direct UPI, bank and gateway-placeholder legs support mixed collections. Pending digital entries never post funds or reduce invoice outstanding. Independent Owner/Accountant verification requires reason and external evidence reference; a UTR or screenshot is not independent confirmation. Gateway confirmation is disabled until Phase 4. Receipt PDFs distinguish verified receipts from unconfirmed acknowledgements; allocation/refund state is generated from retained history. PDF network/script restrictions and concurrency limits are shared with invoices.

## Posting model

| Event                           | Debit                                                     | Credit                                                |
| ------------------------------- | --------------------------------------------------------- | ----------------------------------------------------- |
| Verified collection             | CASH by employee, or BANK by destination                  | Customer ADVANCE                                      |
| Allocate verified funds         | Customer ADVANCE                                          | Customer AR                                           |
| Owner-confirmed payout/refund   | Customer ADVANCE                                          | CASH or BANK                                          |
| Verified handover               | Recipient CASH for counted amount; CASH_DIFF for shortage | Sender CASH for expected amount; CASH_DIFF for excess |
| Deposit submitted               | DEPOSIT_PENDING                                           | Employee CASH                                         |
| Deposit independently confirmed | BANK; CASH_DIFF for shortage                              | DEPOSIT_PENDING; CASH_DIFF for excess                 |

Every posting has an immutable source, actor, timestamp, unique idempotency/reference constraints and an exact account/party/custodian/bank recipe. Deferred DB checks enforce balanced entries, bounded allocations/refunds/credits, independent approvals, nonnegative cash/bank balances and cash reservations. Daily running cash/bank balances reject withdrawals before funding. No handover/deposit creates sales or changes customer receipts. Advances remain liabilities until applied to receivables, not earned revenue. Supplier payment/expense/closing functionality remains subsequent scope.

## State and correction rules

- Payment: recorded digital = PENDING_VERIFICATION; independent decision = VERIFIED or REJECTED; linked Owner reversal = REVERSED. Counted CASH verifies on collection. Digital VERIFIED means a person has confirmed external bank credit using retained evidence, not automated settlement verification. Rejected decisions are terminal; original references remain reserved against duplicate entry. A new actual transaction uses its own unique external reference. Disputed rejection requires business review; the application does not silently reopen it.
- Handover: unsaved form is a draft; persisted SUBMITTED means pending verification. Expected cash snapshots full available custody and reserves that amount. One open handover per sender. Independent recipient COUNT -> VERIFIED when expected/declared/counted agree, otherwise DISCREPANCY. Only an independent Owner can APPROVE a discrepancy. REJECT or sender CANCEL (before count) releases the hold. Sequence checks prevent stale/concurrent decisions. Later collections remain separate custody.
- Deposit: submission removes physical custody into pending-bank clearing. Independent external count verifies or flags discrepancy. Rejection leaves cash in clearing; it does not invent a cash return. Owner may reverse submission only with actual returned-cash evidence and after reversing dependent verification.
- Corrections use linked journal reversals. Unallocate before refund/reallocating or reversing a receipt. Reverse credits/allocations before reversing their invoice. Verified cash history and denomination records cannot be edited or deleted. Cash differences stay in suspense pending a separately approved accounting disposition in Phase 3C; they do not reverse customer payments. Cash expenses remain disabled until 3C.
- Evidence is a restricted text reference/findings record, not an uploaded bank document store. Owner bank configuration uses masked account references; no payment credentials. Additional denominations require Owner currency-validity evidence. Physical counting and bank confirmation remain human duties requiring production acceptance.

## Migrations and validation

Four additive migrations dated 20261104: `001_payments`, `002_cash_custody`, `003_payment_validation`, `004_cash_chronology`; 17 migrations total, 55 public tables. Eight new tables: BankAccount, CashDenomination, Payment, PaymentDecision, PaymentAllocation, PaymentRefund, CashTransfer, CashReview. JournalLine adds custody/bank dimensions; reporting views derive balances and states. Applied migration bytes and prior data remain intact. Runtime gets SELECT/INSERT on new immutable tables and SELECT on derived views, no UPDATE/DELETE; routine startup never rotates credentials.

Financial verifier now reconciles exact six-dimensional posting recipes, payments, receivables, advances, custody and original billing holds. The previous eleven finance probes remain and eight payment/custody probes are added. The receipt has been rendered and visually inspected; this is not physical-printer acceptance. Full current test results are recorded separately in `docs/evidence/phase3b/test-results.json` (verification completed).

## Historical Phase 3A implementation

# Phase 3 implementation ? accounting and billing

3 November 2026. Scope of this checkpoint: **3A only**. Phase 3B, 3C and Phase 4 have not started. This extends checkpoint `dfc1a2a`; existing operational models, source records and applied migrations are preserved. See [UAT](UAT-Phase3.md), [progress](progress.md) and [Phase 4 decision](PHASE-4-READINESS.md). Final execution results are recorded in `evidence/phase3/test-results.json`.

## Working functionality

- Owner-configured seller registration, address, state and numbering prefix; immutable product tax configurations with validity periods and supporting evidence. No production GST rate or HSN is seeded or inferred.
- Delivery-based multi-line draft invoice preview, discounts, locked sales rates, piece/KG precision, GST intra/inter-state, exempt bill of supply and unregistered non-GST bill. Draft cancellation preserves actor, time and reason. Changing a draft requires cancellation and a new draft.
- Posting rechecks `requireInvoiceReadyDelivery` for **every line inside the same transaction**. Database triggers independently validate current readiness, customer/product/tax relationships, authoritative quantity, source cost recognition, remaining unbilled quantity and cost allocation. The check is never delegated to a browser flag or cached draft result.
- Atomic financial-year invoice numbering and posting; drafts consume no number. Partial verified deliveries and multiple partial invoices are supported; concurrent over-invoicing is rejected. Stable request IDs prevent replayed postings.
- Append-only balanced journals with explicit account types, customer/supplier dimensions and source references. Deferred database checks validate the exact account/party/amount recipe, not just an equal debit/credit total. Unsupported or incomplete postings roll back.
- Explicit source inventory recognition, controlled party openings, customer/supplier statements and balances, journal history, trial balance and invoice ageing. CSV statements/trial balance escape formula injection. No editable balance totals.
- Value-only credit notes with cumulative tax rounding, bounded by remaining invoice net; Owner-only reversals preserve the original journal and source. Reversal dependencies prevent reversing recognition under active invoices or invoices under active credit notes. Re-recognition after reversal is supported without duplicate active payable entries.
- Server-generated invoice PDFs, including draft/posted/reversed status, snapshot billing details, quantities, taxes and source references. Local headless Chromium renders escaped HTML with JavaScript and outbound network disabled; two simultaneous renders per process and deadlines bound resource use.
- Eight responsive sections under `/finance`: `invoices`, `customer-ledger`, `supplier-ledger`, `inventory-recognition`, `journals`, `trial-balance`, `ageing`, `billing-settings`. Invoice details/new preview live within the invoice section. Loading, validation, retry, cancellation and posting confirmations use shared forms.

## Accounting decisions

| Event                           | Debit                                    | Credit                                  | Evidence and restriction                                                 |
| ------------------------------- | ---------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------ |
| Recognise received purchase lot | INVENTORY                                | AP with supplier                        | Original receipt movement cost; no stock movement or payment             |
| Recognise opening stock lot     | INVENTORY                                | OPENING equity                          | Owner only; original opening stock cost                                  |
| Post invoice                    | AR with customer; COGS                   | SALES; configured output tax; INVENTORY | Verified delivery and recognised source costs                            |
| Credit allowance                | SALES and original output tax components | AR                                      | Value-only; no return, payment or billed-quantity release                |
| Party opening                   | AR/AP or OPENING                         | Opposite account                        | Owner, unique reference, explicit debit/credit side, reason and evidence |
| Reverse                         | Exact opposite original lines            | Exact opposite original lines           | Owner; one reversal; dependency checks; no reversal-of-reversal          |

Amounts use decimal arithmetic and two-place currency rounding; quantities allow three places for KG and whole pieces only. Invoice cost uses cumulative proportional allocation of the net delivered movement cost, preserving final paise residuals. Credits allocate original tax components proportionally across cumulative credited net value. These are accounting policy choices requiring business/accountant acceptance before production.

Recognition is explicit, not automatic retrospective posting of all operational purchases. A received lot must be recognised before its delivery can be invoiced. Supplier balances therefore reflect recognised source costs and controlled openings, not every unrecognised historical purchase. Input-GST supplier invoice accounting and supplier payments are not implemented. Financial INVENTORY currently equals recognised acquisition costs less invoiced COGS; it is **not a complete physical-stock valuation** until waste, adjustments and period closing are accounted for in later subphases. No gross/net profit dashboard is claimed complete.

Invoice numbering is prefix / financial-year-start YY / six-digit sequence; credit series prefixes `C`. Seller profiles retain immutable snapshots. Operator evidence is an attestation, not external GST registration validation. Production classification, registration, tax treatment, credit-note policy and statutory document requirements require qualified accountant review. Export, reverse-charge, e-invoice/IRN and electronic statutory filing are not implemented; do not use these formats for unsupported cases.

References reviewed for implementation context: [CBIC invoice rules](https://cbic-gst.gov.in/gst-invoice-rules.html), [published CGST rules](https://cbic-gst.gov.in/pdf/15102020_CGST-Rules-2017-Part-A-Rules.pdf), [Playwright PDF API](https://playwright.dev/docs/api/class-page#page-pdf). These do not determine SK Chicken's legal tax classification.

## Database changes and historical preservation

Six additive migrations `202611030001_accounting` through `202611030006_utc_database` extend the existing seven (13 total). New tables: BillingProfile, TaxConfiguration, InvoiceSequence, LedgerAccount, JournalEntry, JournalLine, Invoice, InvoiceItem, InventoryRecognition, OpeningBalance, CreditNote and FinancialOperation. SQL supplies foreign keys, strict checks, append-only guards, deferred source-recipe validation, invoice consumption and active recognition views/guards. Some cross-domain relationships are scalar Prisma fields backed by SQL foreign keys; SQL migrations remain authoritative for constraints/triggers.

- 001: financial schema, chart and initial guards.
- 002: source receipt field/deferred trigger corrections, immutable command evidence and registration checks.
- 003: invoice source alias and matching journal validation.
- 004: reversal/re-recognition support and canonical dates.
- 005: database-generated immutable posting readiness evidence (quantity, movement cost and resolved review IDs).
- 006: UTC database default, complemented by explicit UTC application connections. Late-evening regression exposed mixed local/UTC timestamps. Existing timestamps are preserved, not silently rewritten. Older database-generated synthetic timestamps may reflect the former local session zone; historical intraday audit/report ordering needs provenance-aware review before real-data migration. Financial document dates are explicit business dates.

Earlier migration attempts exposed SQL source/alias defects; fixes are additive, never edits to applied migration bytes. There are 33 synthetic posted invoices created before migration 005 with null postingEvidence. Their original records remain immutable; they are not backfilled with invented historical proof. All newly posted invoices receive canonical evidence, tested including a corrected 9 KG delivery. Original H01/H02 remain FLAGGED and invoice-blocked with no invented Owner decisions. New invalid imports are confined to fresh test fixtures.

## Security and operational boundaries

Every API/page/service checks the active session/role. Owner controls seller/tax configuration, openings and reversals. Owner/Accountant can draft/post/cancel invoices, credit notes and purchased-stock recognition. Sales can read invoices, customer statements and ageing but cannot see cost/posting cost evidence, supplier ledgers or company trial balance. Driver has no Phase 3A financial access; own cash access belongs to 3B. API writes require the configured Origin, bounded JSON and strict schemas.

Runtime `skchicken_runtime` has only required reads/inserts and narrow mutable draft/sequence columns. It cannot edit journal lines/headers, delete invoices, create accounts or administer PostgreSQL. Audit and idempotency data commit atomically. Existing Phase 1 sessions and Phase 2 operational permissions remain in place.

PDFs need a supported installed browser on the deployment host (`PDF_BROWSER_CHANNEL`, local default `chrome`). Browser binaries and OS dependencies are deployment prerequisites, not bundled in client code. No browser authentication state or configured secrets are committed. No live payment, messaging or AI provider is called.

## Validation and continuation

Execute `npm.cmd run lint`, `typecheck`, `test`, `test:integration`, `test:audit`, `test:finance`, `build`, `test:e2e` and `format:check`. Browser tests use `PLAYWRIGHT_CHANNEL=chrome` against a production server. Local DB probes: `node scripts/verify-finance.mjs`; set `VERIFICATION_EVIDENCE_DIR=docs/evidence/phase3` before `verify-remediation.mjs` and `verify-local-recovery.mjs` to preserve prior phase evidence.

Next authorised development subphase after 3A acceptance: design 3B posting rules and implement verified/pending payments, allocations, advances, denominations, driver custody and independent handover verification. Never infer payment from a UTR. Then 3C expenses, waste/adjustment financial treatment, reconciliation, closing and reports. Existing financial API/UI explicitly states collection is not implemented. Phase 3 is not complete until these subphases pass their separate gates.
