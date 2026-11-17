# Roadmap

Phase 1 is preserved: authentication, Owner/Sales/Driver/Accountant roles, protected navigation, immutable audit, seeded demo and regression tests. The inherited native database migration check is now verified.

Phase 2 is implemented and locally verified: masters/rates, piece/kg orders, partial receipts/lots, transaction-based inventory/reservations, concurrency-safe dispatch, driver delivery/returns/shortages and real operational dashboards. See progress.md and UAT-Phase2.md for actual results and manual Not Tested gates. Accounting is not implemented.

Phase 3 is blocked by the independent Phase 1/2 audit. Close the Critical/High findings and readiness gates in PHASE-3-READINESS.md before implementation. The future scope remains:

1. Confirm business-approved GST/non-GST configuration, numbering, rounding and statutory classification without inventing rates.
2. Design immutable customer/supplier ledgers, approved opening-balance journals and stock/cost-to-invoice links. Map actual delivery quantities and later adjustments without rewriting Phase 2 history.
3. Implement invoices, PDF documents, credit/debit corrections, payment allocations, advances, refunds/reversals and ageing with unique transaction references.
4. Implement mandatory denomination counts, driver cash custody, accountant verification/handover, shortages/excesses, closing balances and deposits. Lock verified entries and use corrections.
5. Add expenses, accounting reports and reconciliation, with financial conservation, permissions and concurrency tests. Distinguish sales, collections, cash flow and profit.

Phase 4: Razorpay sandbox, official WhatsApp mock/test provider, verified webhooks, transactional outbox jobs, retries and reconciliation. No claim of live integrations without verified credentials/events.

Phase 5 (implemented, see PHASE-5-IMPLEMENTATION.md): permanent Owner Ask AI using read-only authorised reporting tools, English/Hindi/Hinglish, dated source references and permission/accuracy tests; no unrestricted generated SQL.

Phase 6 (in progress): installable PWA with offline page, production runner, daily backups and a free single-machine deployment are implemented (PRODUCTION-FREE.md). Remaining: full PWA/offline synchronisation, real-device usability, security/load testing, least-privilege production DB, backup/restore rehearsal, deployment and business pilot sign-off. No production launch before these gates.
