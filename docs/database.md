# Phase 3C database extension - 5 November 2026

Five additive migrations extend the17 Phase3B migrations:202611040005_expenses,202611040006_closing,202611050001_closing_count_guard,202611050002_supplier_chronology,202611050003_current_expense_policy. Earlier applied SQL bytes are preserved. New tables:ExpenseCategory, Expense, ExpenseRevision, ExpenseEvent, ExpenseAttachment, EmployeeReimbursement, SupplierSettlement, ClosingSession, ClosingCount, ClosingEvent, ClosingAdjustment. Total expected66 public tables; final recovery evidence records the actual count.

JournalLine.employeeId has a User FK and distinct EMP_PAYABLE recipe dimension. Source-backed deferred balance checks reuse finance_expected_postings; all new source histories are insert-only. ExpenseState/ClosingState are derived views. Financial posting, closing and adjustment operations use finance_lock with transactional idempotency. Closed-period triggers protect journals and dated source/stock records. Supplier payable chronology and current category policy are database enforced. Native runtime privileges retain SELECT/INSERT only on immutable histories; migration credentials are never runtime credentials. See [implementation](PHASE-3C-IMPLEMENTATION.md) and [final evidence](evidence/phase3c).

# Database

## Phase 3A schema and integrity

There are now **13 additive migrations and 47 restored public tables** (including Prisma migration metadata). Phase3A migrations001?006 dated20261103 add twelve financial tables, source recipe/immutability guards, reversible active stock recognition, canonical invoice posting evidence and UTC database configuration. No old migration bytes or source transactions were replaced. SQL foreign keys cover cross-domain scalar Prisma IDs; deferred constraints and views are maintained in migrations.

Posted journals and business records are append-only. Only draft invoice status/number/posting evidence and line cost can change through guarded transitions. Receivable/payable balances are derived from journal lines, never editable totals. FinancialOperation stores stable request IDs and payload evidence. Runtime account/chart/journal privileges remain restricted. [Detailed schema decisions](PHASE-3-IMPLEMENTATION.md) explain source costing, the33 older synthetic invoices with absent postingEvidence, and preserved pre-UTC timestamp provenance.

Prisma 7 uses the PostgreSQL driver adapter and server-only DATABASE_URL. The Phase 1 migration is unchanged; Phase 2 adds two migrations. No tables are dropped or recreated.

- `202610300001_foundation`: User, Account, Session, Verification, RateLimit, AuditLog, isolated DemoSnapshot and append-only audit trigger.
- `202610300002_trading`: Customer/CustomerAddress, Supplier/SupplierProduct, Product, CustomerRate/RateHistory, SalesOrder/SalesOrderItem/OrderHistory, Purchase/PurchaseItem/PurchaseHistory, GoodsReceipt, StockLot/StockMovement/StockReservation, Trip/Dispatch/DispatchItem, DeliveryConfirmation/DeliveryDiscrepancy, TradingLock and TradingOperation. Adds indexes, unique references, numeric checks and append-only guards for stock movements, outcomes, receipts, histories and operation results.
- `202610300003_trading_integrity`: Customer rate-history and discrepancy-resolver foreign keys, whole-piece DB guards, delivery-total conservation and immutable product-unit trigger.

IDs are stable cuid/UUID references. Business documents use separately unique readable random references; these are not statutory invoice numbers. Supplier references are unique per supplier. Lot reference, receipt request, delivery request, dispatch-item outcome and posting keys have unique constraints. Foreign keys restrict deletion of referenced business history; no financial postings or delete APIs exist.

Quantities are Decimal(18,3), rates/credit limits Decimal(18,2). Pieces are additionally checked as whole numbers. Actual measured kg is independently stored on receipts, dispatch lines and delivery outcomes. Credit terms are metadata only. No opening balance field masquerades as a ledger.

Immutable stock movements reference product, lot, actor and optional dispatch line; sourceId points to the originating receipt/outcome/discrepancy or operation key. A lot can reference its goods receipt. Reservations reference an order line/product and hold remaining reserved quantity; every change is made through an audited transaction. Order amendment retains voided prior lines and immutable JSON snapshots. Delivery discrepancy resolution preserves the original immutable confirmation and appends stock postings/audit.

All trading writes first update the singleton TradingLock row. This is a transaction-scoped PostgreSQL row lock, not a stock total. READ COMMITTED reads after lock acquisition see preceding committed writes. Reports use REPEATABLE READ. All physical totals are recalculated from the ledger; FIFO allocation uses per-lot warehouse balances. No projection table can be manually edited to change stock.

Native PostgreSQL 16.15 was verified on 127.0.0.1:5434. Prisma Migrate was tested on a fresh database and on a separate existing Phase 1 database containing a user and immutable audit event. Both records remained identical after Phase 2 migration; evidence is in `docs/evidence/native-upgrade.json`. The original PGlite data remains preserved at .local/pglite and is not the acceptance database.

Use `npm run db:migrate` for deploy, `db:generate` for generated types, `db:seed` for development users and `db:seed:trading` for optional master samples. Neither seed overwrites existing records or creates fake financial balances. Runtime DB roles must have no schema ownership/DDL/TRUNCATE privileges. The local test owner is an administrative development role, not a production privilege model.

## Phase 2.1 additive upgrade

Three migrations dated 20261031 add GoodsReceipt.allocatedCost and StockMovement.costAmount as numeric(28,2), dispatch cancellation reason/actor/time, and DB guards for KG weight agreement, product/source relationships, posted costs/lines, Owner-only loss approval, terminal trips and available stock. They preserve original operational facts. Historical replay fills only new cost columns in a transaction, with an immutable system audit event. Six applied checksums were verified and a fresh six-migration deployment was executed.

Posted lot costs cannot be edited. Receipt allocations and proportional movement cost residuals are the valuation source. StockReservation remains a subset of warehouse stock. Product row locks serialize DB availability guards; TradingLock still serializes service commands. No accounting tables or financial postings were introduced.

Runtime uses skchicken_runtime with explicit table/column grants; migration access is isolated in .env.admin. UPDATE(id) on StockLot exists only to permit SELECT FOR UPDATE; the immutable trigger still rejects actual updates, and unitCost UPDATE privilege is absent. No runtime TRUNCATE/DDL or history mutation permission. See scripts/provision-runtime.mjs and scripts/verify-remediation.mjs.

The SQL migration attributes preserve deployed bytes, including the foundation file's historical CRLF, for stable Prisma checksums across platforms. Do not reformat applied SQL. Current restore verification compared all 32 tables with full-row hashes; see evidence/remediation/restore.json. Restored/fresh verification databases are isolated local copies, not production replicas.

## Phase 2.2 historical controls

Migration `202610310004_historical_review` adds HistoricalProvenance, HistoricalException and append-only ExceptionReview, plus StockMovement.reviewId. Views HistoricalExceptionCandidates and DeliveryBillingReadiness distinguish source contradictions, retained reviews and authoritative billing quantities. Triggers validate provenance capture, Owner decisions, sequencing, exact correction movements and immutability. Seven migrations now apply; old SQL bytes are unchanged. Runtime has SELECT-only provenance/views and SELECT/INSERT reviews; UPDATE(id) on exceptions only enables row locking and cannot bypass the immutable trigger. The migration records exact known audit-fixture provenance without changing source records. See [Phase 2.2](PHASE-2.2-REMEDIATION.md) for custody/cost rules and test-only legacy imports.

## Phase 3B database extension

Applied additive migrations 202611040001 through 004; 17 total, 55 public tables. Payment/PaymentDecision/PaymentAllocation/PaymentRefund, BankAccount/CashDenomination and CashTransfer/CashReview are append-only. JournalLine adds custodianId and bankAccountId FKs. PaymentBalances, ActiveAllocations, InvoiceBalances and CashTransferState are derived views. Fixed-precision amount columns, source-specific recipes, deferred invariant checks and the shared transaction lock protect concurrent posting. `finance_expected_postings` extends earlier source recipes to custody/bank dimensions; `cash_available` subtracts pending handover reservations. `finance_cash_chronology` rejects negative daily running cash/bank balances. All original source gates and migration bytes remain intact. Recovery verifies all 55 tables. See [implementation](PHASE-3-IMPLEMENTATION.md).

## Phase 4A migration 202611060001_payment_gateway

Additive. Tables (insert-only): PaymentLink, PaymentLinkEvent, GatewayEvent (unique provider+eventId, body hash, sanitised payload), GatewayEventAttempt, GatewayPayment (unique provider payment, one per ledger Payment), GatewayRefund, GatewayRefundEvent, GatewaySettlement, GatewaySettlementItem (unique per provider record). Views: PaymentLinkState, GatewayEventState, GatewayRefundState, GatewayPaymentState. Ledger accounts GATEWAY_CLEARING and GATEWAY_FEES; journal kind GATEWAY_SETTLE. Replaced functions keep all earlier recipes: finance_expected_payments (gateway clearing for GATEWAY captures/refunds), finance_expected_postings (adds finance_expected_gateway), payment_source_guard (gateway verification only by `system-payment-gateway`). New guards gateway_guard and deferred gateway_invariants. PaymentRefund source check now allows neither cash nor bank only for provider-recorded gateway refunds. Runtime receives SELECT/INSERT only. 23 migrations, 75 tables.

## Phase 4B migrations 202611060002_whatsapp and 202611060003_whatsapp_template_name

Additive, insert-only tables: WhatsAppTemplate (Owner-only, versioned, UTILITY), MessagingConsent, NotificationOutbox (unique dedupeKey), NotificationAttempt (unique per attempt; trigger notification_guard requires consent and an approved current template for SENDING), WhatsAppWebhook (unique body hash), WhatsAppMessage (unique provider message ID), WhatsAppMessageStatus (unique per message and status). Views: CurrentWhatsAppTemplate, CurrentMessagingConsent, NotificationState. Migration 0003 replaces the template-name check (PostgreSQL regex repetition limit). Runtime has SELECT/INSERT only. 25 migrations, 82 tables.
