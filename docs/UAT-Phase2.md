# Phase 2 acceptance checklist

**Historical scoped results:** the independent [Phase 1/2 audit](PHASE-1-2-AUDIT.md) found additional failures. Use [UAT-Phase1-2.md](UAT-Phase1-2.md) and [PHASE-3-READINESS.md](PHASE-3-READINESS.md) for current acceptance; Phase 3 is NOT READY.

Executed 30 October 2026 against native PostgreSQL 16.15, Node 24.22.1 and the production Next.js build at http://127.0.0.1:3000. All records are synthetic development fixtures. These are executed technical acceptance results, not business-owner pilot sign-off or production certification.

The ten scenarios below consolidate all 17 mandatory test areas in the Phase 2 request. Automated steps execute through the application service with the real database; browser evidence additionally exercises authenticated APIs and working forms. No scenario is marked Passed solely from code inspection. Detailed record IDs and execution time are in [integration evidence](evidence/phase2-integration.json); cases are in [integration tests](../tests/integration/trading.test.ts), [unit tests](../tests/unit/trading.test.ts) and [browser tests](../tests/e2e/trading.spec.ts).

## UAT01 - Customer, supplier and product masters

**Steps:** Create piece product, customer with two addresses and credit terms, and supplier with product/rate. As Sales update contact/address; attempt changing credit limit. Resubmit a stale edit. Create an order and attempt customer deactivation. In the browser create all three masters and search their records.

**Expected:** Records and relationships persist; Sales cannot change financial terms; stale updates and deactivation with open orders fail without losing history.

**Actual:** Two customer addresses and supplier-product link persisted. Sales contact edit succeeded; credit-limit edit, stale version and deactivation with an open order were rejected. Browser form creation and lookup succeeded.

**Status:** Passed. **Evidence:** UAT01 in integration evidence and full pieces browser workflow.

## UAT02 - Piece orders, locked rates and amendments

**Steps:** Receive 1,000 pieces; set customer rate 11.25; book 500 pieces. Check physical/reserved stock before confirmation. Confirm; change product default to 99.00. Attempt Sales amendment, then Owner amendment to 450 at 10.50. Inspect revisions, attempt invalid reconfirmation, then cancel.

**Expected:** Draft booking does not move or reserve physical stock. Confirmation reserves stock and preserves agreed rate. Only Owner can amend a confirmed rate; revisions remain. Invalid transitions fail; cancellation releases reservation.

**Actual:** Warehouse remained 1,000 and reservation zero on booking; confirmation reserved 500. Original rate remained 11.25 after master change. Sales amendment rejected; Owner amendment recorded with three history entries and reservation 450. Reconfirmation rejected and cancellation released reservation.

**Status:** Passed. **Evidence:** UAT02, integration transition assertions and unit permission validation, browser confirmation.

## UAT03 - Measured kilograms and decimal precision

**Steps:** Receive 10.125 kg; book/load 1.125 kg at 12.35; deliver 1.100 kg and record 0.025 kg return. Check provisional rounding. Attempt fractional pieces and product unit conversion. Open a 2.125 kg order in the browser.

**Expected:** Kg precision is three decimals, pieces are whole numbers, currencies round half-up to two decimals. No implicit piece/kg conversion. All delivered/return quantities retain their units.

**Actual:** Provisional value was 13.89; delivered quantity was 1.100 kg with 0.025 kg segregated as return pending. Fractional pieces and unit changes rejected. Browser displayed 2.125 correctly. Unit tests also reject invalid numeric syntax and excess precision.

**Status:** Passed. **Evidence:** UAT03; trading unit tests; kg browser workflow.

## UAT04 - Purchase drafts and partial goods receipts

**Steps:** Create 100-piece purchase at 8.10; amend supplier reference and inspect history. Verify no stock from draft. Post 60 received against 70 expected with shortage reason; retry same request ID. Attempt over-receipt; receive remaining 40.

**Expected:** Only actual posted receipts increase inventory; discrepancy and lot references persist. Retry cannot duplicate stock. Excess receipt fails. Partial/full receipt statuses and purchase history are correct.

**Actual:** Draft stock zero; two purchase revisions retained. First receipt increased stock to 60 once; purchase became PARTIALLY_RECEIVED. An attempted 41-piece excess failed. Second receipt of 40 completed purchase as RECEIVED. No accounting/payment records were posted.

**Status:** Passed. **Evidence:** UAT04; full browser receipt form.

## UAT05 - Complete 1,000 / 500 / 480 / 20 reconciliation

**Steps:** Receive 1,000 pieces. Confirm and reserve a 500-piece order. Plan then confirm dispatch. Driver records 480 delivered and 20 returned with acknowledgement/reason. Check return custody before receipt. Owner physically verifies the synthetic return through the return receipt action. Inspect ledger and balances; attempt changing immutable movement history.

**Expected:** Reservation is part of warehouse stock, not extra stock. Loading moves 500 warehouse to transit once. Delivery moves 480 to delivered and 20 to return pending. Only Owner receipt makes the saleable return available. Ledger is immutable and conservation difference zero.

**Actual:** Final warehouse and available stock 520; delivered 480; transit zero; return pending zero; unexplained ledger difference zero. Ledger modification rejected. The full workflow was also executed through browser forms, including device draft save/restore with the browser network offline and explicit submission after reconnecting.

**Status:** Passed. **Evidence:** UAT05 record IDs/balances; desktop/mobile loading, delivery and reconciliation images in evidence/. A zero ledger difference demonstrates transaction conservation, not an independently performed warehouse stocktake.

## UAT06 - Rejection, unresolved shortages and damaged returns

**Steps:** Reject a 50-piece load: 40 returned, 10 unresolved. Verify unresolved quantity stays in transit. Owner resolves 10 as loss and receives 40 saleable. Separately reject 10 damaged pieces and receive the return as DAMAGED.

**Expected:** No silent order rewrite; original delivery capture remains. Unresolved stock remains in custody until resolved. Saleable return becomes warehouse stock only on receipt. Damaged returns go to waste and never become available.

**Actual:** Main outcome reconciled to warehouse 40 and waste 10. Separate damaged-return case reconciled to waste 10 and available zero. Original confirmations and discrepancy records remained.

**Status:** Passed. **Evidence:** UAT06 and supplemental UAT06b integration case.

## UAT07 - Opening stock, wastage and negative-stock controls

**Steps:** Post verified opening quantity 100. Attempt second opening. Reserve 90. Attempt loss of 11, then post verified wastage 10.

**Expected:** Opening allowed only as first stock movement. Loss cannot consume reserved stock or make available stock negative. Owner-approved adjustment retains actor, reason and source.

**Actual:** Second opening rejected; 11-piece loss rejected; 10-piece wastage posted. Available stock zero, reserved 90, warehouse 90 and waste 10.

**Status:** Passed. **Evidence:** UAT07; stock movement and adjustment integration assertions.

## UAT08 - Concurrency, retries and atomic dispatch

**Steps:** Receive 100; concurrently confirm two 80-piece orders. Plan two competing 80-piece dispatches for the sufficiently reserved line; confirm concurrently. Retry posted dispatch with same and fresh request IDs. Reuse an idempotency key for a different payload. Separately attempt a two-order dispatch with one over-reserved line; then post a valid 30+40 load.

**Expected:** Partial-reservation/backorder policy reserves at most 100. Only one competing load succeeds. Replays cannot repost stock; changed payload under same key fails. Invalid multi-line dispatch rolls back every line.

**Actual:** Both confirmations succeeded with total reservation 100 and available zero. Exactly one competing dispatch succeeded; transit remained 80 after retries. Key conflict rejected. Invalid multi-order dispatch left transit zero and reservations 70; valid dispatch loaded 70 atomically.

**Status:** Passed on native PostgreSQL. **Evidence:** UAT08 and UAT08b; engine/version in integration evidence. This is concurrent correctness testing, not a throughput/load benchmark.

## UAT09 - Four-role permissions and Phase 1 preservation

**Steps:** Attempt owner-only stock mutation as Sales, Driver and Accountant. Read forbidden masters/purchases. Attempt delivery as another driver. Inspect scoped driver payload. Sign in/out with all four roles; test inactive-user rejection, anonymous access, invalid login, signup closure and hostile origin. Open ten operational screens as Accountant and attempt API mutation. Upgrade a separate populated Phase 1 native database with Phase 2 migrations.

**Expected:** Permissions enforced server-side regardless of hidden UI. Drivers see only own assignments without prices; Accountant is read-only. Existing login/audit controls and existing Phase 1 rows survive the additive upgrade.

**Actual:** Forbidden actions rejected; other driver saw no trips and could not post delivery. Financial rate fields absent from driver payload. Accountant mutation returned 403. Existing user and immutable audit data matched exactly before/after Prisma migration. Foundation browser suite retained.

**Status:** Passed. **Evidence:** UAT09; foundation browser tests; Accountant browser test; [native upgrade evidence](evidence/native-upgrade.json).

## UAT10 - Live dashboards, dates and operational visibility

**Steps:** Read Owner dashboard and compare today's order count and pending delivery count against independent database queries. Check Kolkata business-date boundaries, Sales rate output and Driver dashboard scope. Open stock report at mobile viewport.

**Expected:** Metrics use real database records and correct business date. No provisional value is labelled collections or realised profit. No purchase-rate leak to Sales or business-wide figures to Driver. Stock remains readable without page overflow.

**Actual:** Counts matched independent queries; demo=false and business date matched. Cash collection metric absent. Sales customer-rate output excluded purchase rates; Driver dashboard omitted global order count. Mobile stock page overflow assertion passed.

**Status:** Passed. **Evidence:** UAT10 (count is a point-in-time fixture count, not a permanent expected total); date/rounding unit tests; browser overflow assertion and stock screenshots.

## Manual verification and remaining gates

| Item                                   | Expected verification                                                                   | Actual result                                                                      | Status     |
| -------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------- |
| Physical printer                       | Loading list prints legibly on the business printer                                     | Print CSS and browser summary implemented; no physical printer used                | Not Tested |
| Real phones / unreliable field network | Driver verifies touch targets, device storage and reconnect process on deployed phones  | Chrome Pixel 7 emulation and browser offline toggle executed; no real device/pilot | Not Tested |
| Business owner pilot                   | Staff verify rate, backorder, FIFO valuation and return policies with actual procedures | Rules documented; no business-owner sign-off supplied                              | Not Tested |
| Physical warehouse stocktake           | Independent count agrees with system custody/location balances                          | Synthetic ledger conservation verified; no physical stock counted                  | Not Tested |
| Production operations                  | Least-privilege DB role, TLS, recovery/restore and load/security review                 | Local native database verified; production gates deferred to Phase 6               | Not Tested |

Offline support is limited to drafts on an already loaded delivery screen. No offline login, offline reload, service worker or background synchronisation is claimed. Accounting, invoices, denominations, payments, WhatsApp and AI remain outside Phase 2. The later audit identified unresolved Critical/High defects; see progress.md for final measured suite totals and remaining noncritical limitations.
