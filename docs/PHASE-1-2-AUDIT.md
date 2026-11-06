> Phase 2.2 closure, 1 November 2026: **READY FOR PHASE 3 DEVELOPMENT**, not production deployment. All Critical/High development blockers are closed through verified write controls and non-destructive historical review/billing holds. Original H01/H02 remain invalid retained fixtures and cannot be billed; no original value or approval was silently changed. Closure: Critical 1/1, High 6/6, Medium 6/9 (F13/F15/F18 deferred), Low 2/2. 114 tests and 17 independent DB checks pass. See [Phase 2.2](PHASE-2.2-REMEDIATION.md), [UAT](UAT-Phase1-2.md), and [current readiness](PHASE-3-READINESS.md). The dated findings below preserve original evidence, not the current decision.

> Remediation update, 31 October 2026: the original failing regression assertions now pass. Formal closure is still blocked by two retained historical audit fixtures. See [Phase 2.1 remediation](PHASE-2.1-REMEDIATION.md) and [current UAT](UAT-Phase1-2.md). Findings below preserve the original 30 October audit evidence.

# Phase 1 and Phase 2 independent implementation audit

**Decision: NOT READY for Phase 3.** Audit date: 30 October 2026. Reviewed implementation checkpoint: `0caf33c` / `9aeab5b` in `.local/checkpoint.git`. This review examined the actual source, SQL migrations, running application, database and tests; prior completion statements were not treated as acceptance evidence.

The normal piece-based trading path works and the original test suites pass. New adversarial and boundary tests expose unresolved data, cost, custody and workflow defects. Phase 3 financial records must not depend on these unresolved source-data ambiguities. No Phase 3 code, live payment, messaging or AI integration was added.

## Scope and method

Reviewed authentication/session configuration, provisioning scripts, four-role page/API/service checks, every trading command and read projection, Prisma models and SQL constraints/triggers, order/receipt/reservation/lot allocation/delivery logic, all trading React components, dashboard calculations and existing tests. Executed against the production Next.js build with native PostgreSQL 16.15, Node 24.22.1 and installed Chrome, including Pixel 7 emulation.

Added `tests/audit/trading-audit.test.ts`, `vitest.audit.config.ts`, the `test:audit` command and `tests/e2e/audit.spec.ts`. Application modules and migrations were not rewritten. The failing tests assert required safeguards; they are not skipped or marked as expected successes. They intentionally keep the defects reproducible until remediation.

Only synthetic development records were used. Two direct-database probes ran inside transactions that deliberately rolled back. No destructive TRUNCATE was executed; that privilege was inspected. API-generated audit fixtures remain with their history. Previously issued production records do not exist in this environment.

## Actual execution results

| Check                                      | Result during this audit                                                      |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| ESLint                                     | Passed, exit 0                                                                |
| Type checking                              | Passed, exit 0 after correcting a type in the newly added test helper         |
| Existing unit tests                        | 27 passed                                                                     |
| Existing native database integration tests | 16 passed                                                                     |
| New targeted database/business tests       | **3 passed, 9 failed** out of 12                                              |
| Existing desktop/mobile browser tests      | 20 passed                                                                     |
| New browser audit tests                    | **6 passed, 2 failed** out of 8 after correcting an audit-test locator        |
| Production build                           | Passed after the test-helper type correction                                  |
| Prisma migration status and checksums      | All 3 applied; all local SHA-256 checksums match database migration records   |
| Dependency audit                           | 0 reported vulnerabilities in 687 dependency entries; system CA trust enabled |
| Database-wide available-stock query        | No product with negative available stock at inspection                        |
| Persisted product/lot mismatches           | Zero at inspection; the deliberately invalid probe was rolled back            |

The initial combined browser run returned 24 passed / 4 failed. Two failures were in the new audit harness because a global alert locator matched Next.js's accessibility route announcer. Scoping the locator to main content corrected that mistake. A focused rerun returned 6 passed / 2 failed; both genuine failures concern unavailable device storage. Thus the effective browser outcome is 26 passed / 2 failed across the original full run and corrected focused rerun, **not a claimed single 26/28 run**. Normal application behaviour was not changed to make these checks pass.

Evidence: [machine-readable results](evidence/audit/test-results.json), [database inspection](evidence/audit/database.json), [persisted synthetic defect records](evidence/audit/observed-records.json), [baseline integration fixtures](evidence/audit/baseline-integration.json), [all screen captures](evidence/audit/screenshots.md), [combined UAT](UAT-Phase1-2.md). Raw local Playwright/Vitest reports are in ignored `.local/audit/`; failure traces remain in `test-results/`. Do not publish traces without checking for session/request data.

## Verified controls and working behaviour

- Passwords are hashed through Better Auth; signup is closed; roles and activation are not accepted as user-controlled auth fields. Active-user checks run on requests. Four-role login/logout, wrong passwords, hostile origin, anonymous rejection, attempted role escalation, session expiry and replay after logout passed. Session cookies were observed HttpOnly and SameSite=Lax. HTTPS/Secure-cookie production behaviour was not tested on this HTTP loopback environment.
- Customer/supplier/product creation and updates, multiple delivery addresses, financial-term restrictions, version conflicts, piece/kg validation, rate history and locked customer rates pass the existing database tests. Product unit changes and fractional pieces are rejected. Historical order rates survive later master-price changes.
- Purchase drafts and order bookings do not create physical stock movements. Only posted actual receipts increase stock. Partial receipts, duplicate receipt IDs and over-receipt rejection pass. Order confirmation reserves up to availability and leaves the remainder backordered.
- All trading writes acquire a PostgreSQL row lock inside a transaction. Duplicate operation keys bind actor and normalized payload; conflicting reuse fails. Competing reservations/dispatches and multi-order rollback passed. Additional concurrent delivery retries and repeated return receipts passed without double posting.
- The 1,000 received / 500 loaded / 480 delivered / 20 saleable return scenario passed again through desktop/mobile forms and native integration tests: warehouse available 520, delivered 480, transit and return-pending zero. Ledger conservation is not an independent physical stocktake.
- Additional FIFO test: receive 10 at INR 5 and 10 at INR 7; load 12; deliver 10 and receive 2 returns. Remaining warehouse quantity 10 and cost INR 70 matched the implemented FIFO allocation. Invalid delivery totals and attempts to update an outcome/delete movements were rejected.
- Driver reads are scoped to assigned trips without purchase/selling rates. Sales cannot read supplier purchases or override confirmed prices. Accountant trading writes are denied. No unrestricted SQL or client-side gateway secrets were found in the application code.
- Dashboards calculate actual records, keep pieces/kg separate and do not label provisional values as cash collected or realised profit. Date-boundary tests use Asia/Kolkata.

## Findings

Severity: Critical = financial/data-integrity failure or serious security failure; High = core workflow or prerequisite control failure; Medium = important but non-blocking defect/risk; Low = minor usability or copy issue. Database probes below are explicitly distinguished from defects reachable through application APIs. All findings remain open unless noted otherwise.

### F01 - Critical: contradictory authoritative kilogram values are accepted

**Reproduced:** AUD-03. A KG load of 10 accepts `delivered=10` and `measuredWeightKg=9`. The immutable delivery says 10 kg delivered while its separately labelled actual measured weight says 9 kg; inventory posts 10. [Delivery command](../src/lib/trading/service.ts) (`deliver`, around lines 1184-1248), [validation](../src/lib/trading/validation.ts), and [driver form](../src/components/trading/logistics.tsx) do not reconcile these values. The analogous optional fields exist for receiving/loading, but those conflicting-field paths were not separately executed.

**Impact:** Phase 3 cannot safely select the final billable delivered kg. This is a source-data integrity defect; no invoice or actual money was posted in the audit.

**Fix:** Make one authoritative quantity for KG products; reject or eliminate contradictory measured-weight input. Preserve independent measured kg only for PIECE products. Add receipt/load/delivery consistency constraints and tests, and identify existing contradictory records for approved correction.

### F02 - High: Driver can resolve their own stock loss without Owner review

**Reproduced:** AUD-01. Driver reports all 10 loaded pieces lost; stock moves to WASTE and the LOST discrepancy immediately receives `resolvedAt` and `resolvedBy=driver`. It disappears from open-exception counts. [Service](../src/lib/trading/service.ts), `deliver` around lines 1258-1290; [dashboard projection](../src/lib/trading/queries.ts), open discrepancies.

**Impact:** Custody shortage reporting and approval are combined. Although the event is audited and this behaviour was documented in the implementation, it does not provide the requested stock-adjustment approval separation.

**Fix:** Record the report but keep a review state until Owner approval; expose it in exception reports. If the business explicitly delegates final loss approval to drivers, obtain and document that policy decision before accepting this control. Do not silently classify the existing implementation as an independent approval workflow.

### F03 - High: partial receipt costs do not reconcile with stock value

**Reproduced:** AUD-05. Purchase 0.002 kg at INR 5/kg; receive 0.001 kg twice. Received-cost report = **INR 0.02**, warehouse value = **INR 0.01**, with no stock leaving. [Queries](../src/lib/trading/queries.ts), `receivedCost` around 309 and valuation around 335-360.

**Cause:** Each receipt is rounded to paise before summing, while inventory value sums unrounded lot extensions and rounds once. Decimal arithmetic alone does not resolve inconsistent rounding boundaries.

**Fix:** Approve a common cost/rounding policy with explicit residual allocation, then reconcile purchase receipts, lot carrying value, dispatch cost and returns under that policy. Keep provisional order rounding separate from inventory valuation requirements.

### F04 - High: an old draft dispatch reopens a completed trip

**Reproduced:** AUD-02. Create two draft dispatches on one trip; confirm/deliver the first. Trip becomes COMPLETED while the second draft remains. Confirming the old second draft succeeds and reopens the trip. [Service](../src/lib/trading/service.ts), `refreshTrip` around 292-317 and `confirmDispatch` around 1090-1172.

**Fix:** Define a single terminal-trip policy, account for outstanding drafts before closing, and enforce it in confirmation as well as planning. Require explicit reassignment/new trip rather than implicit reopening.

### F05 - High: database permits cross-product lot movements

**Reproduced in a rolled-back direct DB transaction:** AUD-07 inserted a movement for product B referencing product A's lot. Independent foreign keys allow both IDs without asserting they agree. [Schema](../prisma/schema.prisma), StockLot/StockMovement; [migration guards](../prisma/migrations/202610300003_trading_integrity/migration.sql).

**Scope:** The current service supplies matching IDs; no API exploit or persisted mismatch was demonstrated. This is a missing database invariant vulnerable to later posting code/import mistakes.

**Fix:** Add composite foreign keys or equivalent database validation for product/lot and related product/order-line references, plus rollback/negative tests. Verify existing data before adding constraints.

### F06 - High: historical lot cost is mutable without a correction trail

**Reproduced in a rolled-back direct DB transaction:** AUD-08 changed a receipted lot's unitCost from 5 to 99; no trigger rejected it. Warehouse valuation reads this field directly. [Schema](../prisma/schema.prisma), StockLot around 395-406; [valuation](../src/lib/trading/queries.ts).

**Scope:** There is no public API for this update. The failure is at the database boundary and runtime privilege layer.

**Fix:** Protect original cost inputs from update/delete using runtime grants and/or guards; future corrections must have explicit source/history rather than rewriting the original cost. Verify using the actual least-privilege runtime role.

### F07 - High: runtime database identity is an administrator

**Observed:** [Database evidence](evidence/audit/database.json): `rolsuper=true`, `rolcreatedb=true`, `rolcreaterole=true`; can update lot costs and TRUNCATE the stock ledger. No TRUNCATE was executed. This was an isolated development configuration, not a discovered exposed production server.

**Fix:** Separate migration/admin and runtime credentials and rerun security/integrity tests as the runtime role. Deny DDL, ownership, TRUNCATE and unsupported historical mutations. UPDATE/DELETE row triggers alone do not intercept TRUNCATE. PostgreSQL documents these as distinct [privileges](https://www.postgresql.org/docs/16/ddl-priv.html) and [trigger events](https://www.postgresql.org/docs/16/trigger-definition.html).

### F08 - Medium: required dispatch cancellation reason is discarded

**Reproduced:** AUD-06. The reason is required in the command, but `cancelDispatch` only changes status. Neither the Dispatch, AuditLog, TradingOperation result nor order history retains it. A payload hash cannot recover the reason. [Service](../src/lib/trading/service.ts), around 1173-1182.

**Fix:** Persist an immutable dispatch event with before/after status, reason, actor and timestamp, in the same transaction. This should be fixed before relying on dispatch records for financial audit.

### F09 - Medium: deactivation ignores unreceived purchase items

**Reproduced:** AUD-04 permits deactivating a product referenced by an unreceived purchase when no stock/open sales order exists. Code inspection confirms `postReceipt` subsequently requires an active product. [Service](../src/lib/trading/service.ts), `saveProduct` around 518-551 and `postReceipt` around 919-923.

**Impact:** Receipt workflow becomes blocked until Owner reactivates the product. The blocked-receipt call itself was not separately executed; the deactivation was.

**Fix:** Check unreceived active purchase lines before deactivation, or define an explicit fulfil-existing-orders policy while preventing new bookings.

### F10 - Medium: several visible searches are ignored

**Reproduced:** AUD-09 returns a customer rate despite a unique nonmatching search term. Code review finds the same unused search input on movement and delivery-history queries. [Workspace](../src/components/trading/workspace.tsx) renders Search for each resource; [queries](../src/lib/trading/queries.ts) rates/movements/deliveries do not apply it.

**Fix:** Implement documented filters and stable pagination, or remove unsupported controls. Rate pagination also leaves Next enabled without checking whether either returned collection has another page (inspection; not separately tested to exhaustion).

### F11 - Medium: unavailable device storage fails without a usable message

**Reproduced on both viewports:** AUD-UI-02 forces `localStorage.setItem` to throw QuotaExceededError. It escapes the event handler; no main-content error appears. [Common form](../src/components/trading/common.tsx), `saveDraft` around 135-155. The success path also calls removeItem inside the server-save try block; a storage-removal failure can misreport an already committed server save (inspection, not separately executed).

**Fix:** Catch storage failures separately from network/server failures, keep form contents, tell the employee whether the server saved the outcome, and retain the correct retry identity. Add storage-disabled/quota/remove-failure tests.

### F12 - Medium: master selectors silently truncate at 1,000 records

**Source finding:** [Catalog query](../src/lib/trading/queries.ts), around 451-482, limits active products/customers/suppliers to 1,000. The forms have no selector pagination or warning. This limit was not load-tested with 1,001 masters.

**Fix:** Searchable paginated selectors and explicit loading/error states; acceptance boundary tests. Lists being paginated does not remove the separate selector limit.

### F13 - Medium: record details/actions are below long lists

**Source/visual finding:** Masters, Orders, Purchases and Trips append details/forms after the full 50-row table without scrolling or focus management. Full-page screenshots show large navigation distances, especially on mobile. Automation scrolls to locators, which does not represent a novice employee discovering an off-screen form.

**Fix:** Dedicated detail routes, a focused drawer or explicit scroll/focus after opening. Prefer concise driver cards and visible quantity/status over a wide, horizontally scrolling table. No screen-reader or real-phone usability sign-off is claimed.

### F14 - Medium: the audit viewer cannot identify or retrieve older business events

**Source/visual finding:** [Audit page](<../src/app/(workspace)/audit/page.tsx>) shows latest 50 only, and Record displays generic entityType (often Trading), not entityId/reference. [Audit API](../src/app/api/audit/route.ts) omits actor/entity ID. Stored audit records exist, but the owner cannot search/drill into them here.

**Fix:** Owner-authorised event pagination/filtering and record links, with safe before/after details appropriate to the event. Do not expose credentials or session tokens.

### F15 - Medium: production security controls remain unverified/incomplete

**Source/configuration finding:** [CSP](../next.config.mjs) allows unsafe-inline and unsafe-eval. There is no deployment-specific trusted-proxy configuration in auth.ts. HTTP loopback tests do not verify TLS, Secure cookies, proxy header overwriting, session theft resistance or MFA/recovery policy. Fixed-IP throttling passed; resistance to forged forwarded headers at the eventual public ingress was **Not Tested**. Better Auth requires deployment-appropriate [IP/header trust](https://better-auth.com/docs/concepts/rate-limit).

**Fix:** Tested nonce CSP, HTTPS/cookie verification and trusted ingress policy; restrict direct origin access. Security review is incomplete beyond the bounded checks executed here. These are production gates, not proof of a current remotely exploitable vulnerability.

### F16 - Low: isolated demo contains obsolete Phase 2 wording

[Demo page](<../src/app/(workspace)/demo/page.tsx>), around 193, still says delivery workflows arrive in Phase 2. The demo is labelled and owner-only, so this does not contaminate operational calculations. Update the copy to describe its historical fixture status.

### F17 - Low: damaged-return button still promises warehouse receipt

[Delivery history form](../src/components/trading/logistics.tsx) offers DAMAGED but keeps the button text Receive return into warehouse. Backend correctly posts waste in the tested damaged-return case. Make button/confirmation text reflect the selected outcome.

### F18 - Medium: reporting cost grows with full ledger scans

**Source risk:** stockBalance loads all movements for a product; stock valuation repeats it per lot; dashboard repeats per-product movement/reservation reads. A singleton lock serializes writes. This is understandable for a small business, but no realistic volume/latency/concurrency-load threshold has been verified.

**Fix:** Benchmark expected retained history before scale commitments; use database aggregate queries, suitable indexes and carefully reconciled projections if needed. No load-test failure or production throughput number is claimed.

## Functional and UI assessment

All 14 implemented screen routes rendered on both viewports: dashboard, customers, suppliers, products, rates, orders, purchases/receipts, stock, movements, dispatch/delivery, delivery history, audit, accounts placeholder and isolated demo. Main-content loading completed, page-level horizontal overflow checks passed, and a simulated API 503 recovered through Retry. Empty customer-search results rendered correctly. Existing browser tests exercised actual creation, receipt, order, dispatch, driver and return forms. Screenshots were captured for every route; visual review focused on representative layouts and the failure state. This is not exhaustive accessibility or device certification.

The accounts/AI placeholders are explicitly later-phase features and are not counted as Phase 1/2 defects. The original customer/rate/order/unit/permission flow tests pass, but they do not cover all newly discovered boundary conditions. Passing the main stock cycle must not be generalized into full data-integrity assurance.

## Required remediation and retest

Fix F01 first. Resolve F02-F06 and establish the runtime-role validation in F07 before using these records as Phase 3 accounting inputs. Also close the cancellation-history and device-save reporting gaps (F08/F11); triage remaining Medium/Low issues explicitly. Preserve historical rows and use additive, preflighted migrations/corrections.

Rerun unit, existing integration, targeted audit and all browser tests after fixes. Required gates and owners are in [PHASE-3-READINESS.md](PHASE-3-READINESS.md). Backups/restores, physical-device/printer use, real stocktake and business sign-off remain Not Tested. Prior migration-upgrade evidence was inspected; a fresh upgrade/restore was not repeated in this audit. No readiness claim is made from that historical evidence alone.
