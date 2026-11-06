# Architecture

## Phase 3A extension

`src/lib/finance` contains strict commands, decimal calculations, transactional services, authorised projections, CSV and PDF rendering. `/api/finance/[resource]` exposes reads/commands; document/export routes share session and role controls. `/finance/[section]` supplies eight responsive views. Finance reuses the existing TradingLock, so stock corrections and financial consumption serialize across processes. FinancialOperation records immutable command/hash/actor/result; AuditLog commits atomically. Database deferred triggers enforce the precise journal recipe and source consistency in addition to balance.

Invoice posting calls `requireInvoiceReadyDelivery` per line and the DB independently rechecks the readiness view. Posting evidence includes authoritative quantities and resolved review IDs. Production PDF rendering uses Playwright as a server-only dependency, escaped HTML, no JavaScript/outbound requests, bounded capacity and timeouts. UTC connection/database settings align Prisma timestamp semantics; business dates remain Asia/Kolkata. [Implementation](PHASE-3-IMPLEMENTATION.md) documents accounting policies and limits. No integration provider was activated.

Modular monolith: Next.js App Router, React server/client components, TypeScript, Tailwind/CSS, Prisma 7 and PostgreSQL. Existing dependencies and authentication are preserved. No payment, WhatsApp or AI service is invoked.

`src/lib/trading/validation.ts` defines strict Zod commands. `math.ts` owns fixed-precision calculations and Kolkata date boundaries. `service.ts` owns authorised transactional writes and state transitions. `queries.ts` projects authorised read models. `/api/trading/[resource]` exposes GET reads and POST commands. Reusable client forms and operational views live in `src/components/trading`. Server pages enforce role access independently of navigation; every API and service also verifies the current active database user.

Commands use an envelope `{requestId: UUID, command: {type, ...fields}}`. All trading writes update the singleton TradingLock row first inside a READ COMMITTED database transaction. PostgreSQL holds that row lock until commit/rollback. The next writer then reads current balances. This deliberately serialises writes for this single business and avoids overselling across processes; there is no process-local mutex. It trades write throughput for a simple consistent policy. Public code never edits stock totals.

A TradingOperation stores actor, normalised command hash and JSON result in the same transaction as the business write and audit. Replaying the same actor/key/payload returns the stored result. Reusing the key for a different payload/actor conflicts. Dispatch confirmation also guards its status, and delivery confirmation has a unique dispatch-item constraint. Responses use no-store. Writes require JSON, a bounded body and the configured application Origin. No financial records are hard deleted.

Read reports use REPEATABLE READ for a consistent ledger/reservation snapshot. Driver reads use explicit safe projections of assigned trips, customer delivery contact/address and outcome data, excluding prices and costs. Sales sees selling/customer rates and stock quantities; purchase rates, supplier purchases and cost valuation are restricted to Owner/Accountant. Auth session cookies remain database-backed, signup closed and user activation rechecked. Existing audit mutation guards remain.

Admin scripts use Node 24 native TypeScript stripping and a small resolution hook. The sample trading seed is repeat-safe and posts no business transactions. Native PostgreSQL 16.15 on loopback port 5434 is now the validated local engine. PGlite was useful for initial smoke tests but exhibited protocol contention during browser operations and is not a supported Phase 2 acceptance environment.

The UI permits explicit device-local delivery drafts with capture time and a stable request UUID; network errors preserve the same submission identity. Drafts are namespaced by user and dispatch line. Restore and submit are explicit user actions. This is not offline login, an installable PWA or background synchronization. Drafts stay on the device until successfully submitted or browser storage is cleared.

Reference documentation checked: [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html), [application consistency rules](https://www.postgresql.org/docs/current/applevel-consistency.html), [Prisma 7 transactions](https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions), [Better Auth](https://better-auth.com/docs/adapters/prisma). Next.js APIs were also checked against version-matched docs bundled in node_modules/next/dist/docs.

## Phase 2.1 controls

Database functions complement service validation: KG agreement, source links, immutable costing/posted lines, terminal trips, Owner-only loss classification and negative-availability prevention. Stock costs now travel with immutable movements; see business-rules.md for cumulative receipt allocation and residual handling. Grouped stock/dashboard queries avoid returning whole ledgers to application memory. The global service write lock remains a deliberate throughput tradeoff; a peak-load benchmark is still required.

Runtime configuration contains only the restricted database connection. Prisma CLI separately loads .env.admin; do not deploy that file with the application. PostgreSQL SELECT FOR UPDATE needs UPDATE privilege on at least one column, so StockLot grants UPDATE(id) only while its immutable trigger rejects edits; unitCost remains ungranted. References checked: [PostgreSQL 16 SELECT](https://www.postgresql.org/docs/16/sql-select.html) and [GRANT](https://www.postgresql.org/docs/16/sql-grant.html).

Storage exceptions are caught explicitly; a successful delivery remains committed even if device draft removal fails. The form displays the server outcome and disables resubmission. Historical integrity warnings remain until approved disposition of prior audit fixtures; there is no new financial workflow.

## Phase 2.2 exception boundary

The modular monolith now includes `/exceptions`, Owner-only review commands and restricted read APIs. Immutable DB evidence and review events form an overlay on original delivery/discrepancy records. Database triggers post exact, linked custody corrections atomically; TradingLock and review sequence checks protect retries and competing decisions. DeliveryBillingReadiness is the non-authoritative-transaction boundary for future billing: its server helper acquires the write lock and must be used within the future financial transaction. Operational projections use net movements and expose historical holds. No financial module is implemented.

## Phase 3B extension

Payment commands compose with the existing audited financial transaction service; no parallel ledger. A shared lock serialises trading/financial mutations, stable request IDs bind actor and payload, and DB source recipes/invariants reject unsupported or partial postings. Payment/custody read APIs use consistent repeatable-read snapshots; role scoping is server-side. Receipt PDFs reuse the restricted local rendering service. No integration worker or live gateway is activated. See [Phase 3 implementation](PHASE-3-IMPLEMENTATION.md).

## Phase 4A payment gateway

`src/lib/integrations/payments` adds a provider interface (Razorpay REST adapter and offline mock), server-only configuration, webhook ingestion, event processing and settlement. It reuses Phase 3B payment sources, journal helpers, database recipes and the TradingLock; there is no second ledger. Provider calls happen outside database transactions with deterministic idempotency keys; local records are written afterwards in one locked transaction. The public webhook stores a signature-verified, sanitised event before acknowledging and processes it after the response (`after`); `/api/integrations/worker` retries due events. See [Phase 4 implementation](PHASE-4-IMPLEMENTATION.md).

## Phase 4B WhatsApp

`src/lib/integrations/whatsapp` adds a messaging provider interface (Meta Cloud API adapter and offline mock), a transactional outbox, a send worker with claim/retry/dead-letter states, consent and template rules, and a signed inbound webhook. Business modules only insert a deduplicated outbox row inside their existing transaction; sending happens later, so posting never depends on WhatsApp. Customer document links are HMAC-signed, expiring and name one document. See [Phase 4 implementation](PHASE-4-IMPLEMENTATION.md).

## Product UI platform (Stage 1)

The workspace layout is a client `AppShell` (`src/components/shell/app-shell.tsx`) fed by a server layout that filters the navigation model (`src/components/shell/nav.ts`) by role; pages and APIs still enforce permissions independently. Theme preference lives on `<html data-theme>` (set before paint, read through `useSyncExternalStore`). The design system is token-based CSS with light and dark palettes. The dashboard composes existing read models (`readTrading`, `readReport`) plus `src/lib/insights.ts` attention counts; charts are server-rendered SVG with no client library.
