# Requirements

## Current scope: Phase 3A

Billing from verified deliveries, immutable balanced accounting journals, customer/supplier ledgers, controlled openings, source inventory recognition, credits/reversals, configured tax formats and PDF invoices are implemented. Every posting rechecks the Phase2.2 readiness gate inside its transaction. Partial invoices never exceed authoritative delivered quantity. No production tax classification is inferred.

Phase3B payments/advances/allocations/denominations/handovers and Phase3C expenses/closing/full financial reports remain pending. Neither sales nor receivables are described as collections or profit. See [implementation](PHASE-3-IMPLEMENTATION.md) and [current UAT](UAT-Phase3.md). Earlier phase-only scope descriptions below are historical.

SK Chicken is a single business using a central PostgreSQL database and responsive web interface. Owner, Sales, Driver and Accountant roles are preserved. The future PWA will share the same backend.

Phase 1: closed password authentication, database sessions, permissions, navigation, immutable audit records, migrations and guarded sample data. Owner-only /demo preserves the isolated Phase 1 sample snapshot.

Phase 2: create/read/update customers (multiple addresses, contacts, GSTIN, terms and credit limits), suppliers (products and purchase rates), products in whole pieces or measured kg, dated customer selling rates with history, draft/confirmed orders with locked rates and audited amendments, purchases and actual partial goods receipts, lots, stock movements/reservations, trips, draft/confirmed dispatches, assigned driver delivery outcomes, discrepancies and verified returns. Operational dashboards use database calculations. No implicit conversion between pieces and kg.

Stock-affecting commands must be transactional, idempotent, concurrency-safe and auditable. Booking and draft purchases do not change physical stock. Inventory reconciliation must account for warehouse, transit, returns pending receipt, delivered and waste without counting reservations twice. No negative available inventory is permitted.

Later phases: invoices, customer/supplier ledgers and opening balances with accounting source records; cash denominations, allocations, advances, verified handovers, expenses, payments, reconciliation and reports; Razorpay sandbox, official WhatsApp Cloud API and jobs; owner read-only AI; installable/offline PWA and production pilot. No financial opening balance, tax rate, payment or invoice is fabricated during Phase 2.

Ten Phase 2 acceptance scenarios and executed evidence are recorded in UAT-Phase2.md. Native PostgreSQL testing is required; PGlite smoke testing alone is insufficient for trading acceptance.

## Phase 2.1 acceptance clarification

New KG transactions must have one consistent actual weight; driver loss reports require independent Owner approval; partial receipt paise allocations and movement costs must reconcile. Completed trips are terminal; posted costs/source links are protected in the database; runtime access must be non-administrative. Cancellation and storage failures must preserve accurate evidence/status. These controls are implemented and tested. Historical invalid audit fixtures still need approved disposition before formal Phase 3 readiness. No Phase 3 feature was started.

## Phase 3B implemented scope

Customer cash/UPI/bank/gateway-placeholder records; mixed and partial payments; advances, allocations and refunds; denomination counter; custody, independent handover and Owner discrepancy approval; deposit clearing/verification; payment reconciliation and receipt PDF. Phase 3C expenses, closing and profitability remain pending. Live payment and messaging integrations remain Phase 4. See [current acceptance](UAT-Phase3.md).
