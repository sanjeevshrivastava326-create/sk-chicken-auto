# macOS setup, fresh-install fixes and backend requests B1-B6 - 16 November 2026

Phase 4 status unchanged (INCOMPLETE pending Razorpay/Meta test modes); Phase 5 not started. Set up on macOS with Docker PostgreSQL 18 (`compose.yaml`) and Node 24.

- Fresh-install defects fixed: (1) admin scripts crashed because Node type stripping rejects constructor parameter properties (`MessagingError`, `ProviderError`, provider classes) - now explicit fields; (2) `provision-runtime.mjs` revoked all privileges and re-granted only Phase 1-3A tables, stripping grants added by later migrations - it now snapshots and re-applies them; (3) migrations grant to `skchicken_runtime` and must run after the role exists - new `npm run db:bootstrap` (ensure role, migrate, provision).
- Backend requests B1-B6 implemented (see ui-backend-requests.md). New `tests/finance/backend-requests.test.ts` (BR-01..04); REP-02 also reconciles `receivables-ageing`.
- Automated tests now run against a separate `skchicken_test` database (`npm run test:db -- --create`, then `npm run test:db -- test:finance`), keeping the working/demo database free of synthetic records.

| Check                       | Actual result (fresh database)                      |
| --------------------------- | --------------------------------------------------- |
| Unit / integration          | 51 / 16 passed                                      |
| Audit                       | 32 passed, 1 failed (HIST-10)                       |
| Financial                   | 82 passed, 4 failed (FIN-02, FIN-10, P4C-03, WA-04) |
| Lint, typecheck             | Passed                                              |
| format:check                | Only pre-existing `docs/ui-audit.md` warning        |
| Build, browser (Playwright) | Not run in this session                             |

The 5 failures reference records that exist only in the original Windows database (H01/H02 fixture `cmvuw88as003dqk7gm4woazyz` and a retained overdue invoice); they cannot pass on a fresh database and were not modified, skipped or weakened.

# Product UI platform - Stage 1 - 6 November 2026

Owner-approved direction: rebuild the interface and upgrade architecture while keeping the proven database, accounting rules and every existing test. Stage 1 delivered:

- New design system (`src/app/globals.css`): light/dark/system themes from colour tokens, tabular figures, restyled cards, forms, tables, tabs, status pills and summary grids; existing class names kept so every screen adopts the look without behaviour changes.
- New app shell (`src/components/shell`): grouped, permission-filtered sidebar; breadcrumbs; Ctrl+K command palette; theme switch; always-visible sign out; phone drawer and role-specific bottom tab bar.
- New role-aware dashboard: Owner/Accountant KPIs (sales, verified collections, outstanding with overdue, cash and bank), 14-day sales/operating-profit chart, needs-attention queue, quick actions; driver and sales views. Readable Indian dates/currency (`src/lib/format.ts`); stale phase wording removed.
- Defect found and fixed during regression: the new stylesheet hid `.printable-trip` on screen, hiding trip dispatch and draft controls (3 browser cases failed); rule removed.

Executed: unit 51, integration 16, audit 33, financial 82, browser 70 passed (0 skipped/flaky); lint, typecheck, format:check and build passed; 22 screens per theme walked through as each role with no errors or horizontal overflow. No schema or migration change. Phase 4 status is unchanged (INCOMPLETE pending provider test modes); Phase 5 not started. Next: Stage 2 redesigns workspaces screen by screen (sales desk, driver app, accountant workbench) and adds the background job runner, structured logging and a clean demo dataset.

# Phase 4 credential-free verification complete - 6 November 2026

**Phase 4 INCOMPLETE. Phase 5 NOT READY.** Every Phase 4 check that does not need external accounts now passes. Remaining blockers are external only: Razorpay test mode (P4-R01-06) and Meta WhatsApp test mode (P4-W01-05). The Owner checklist is in [PHASE-4-EXTERNAL-CHECKLIST.md](PHASE-4-EXTERNAL-CHECKLIST.md). Nothing was sent to Razorpay or Meta.

- Added simulated provider contract tests (real adapters, in-test HTTP simulator of documented shapes; clearly not provider verification), recon pagination unit test and route-level browser checks for signed PDFs, the worker endpoint, duplicate webhooks and the return page.
- P4-DEF08 fixed: Razorpay cancels only unpaid (`created`) links, but the service and screen offered cancellation for partially paid links, which the provider would refuse. Cancellation is now limited to unpaid links and refused locally otherwise.

| Check                                         | Actual result                                     |
| --------------------------------------------- | ------------------------------------------------- |
| Unit / integration / audit                    | 51 / 16 / 33 passed                               |
| Financial                                     | 82 passed (6 new simulated-contract cases)        |
| Browser (desktop Chrome + Pixel 7)            | 70 passed, 0 skipped/flaky (4 new)                |
| Lint, typecheck, format:check, build          | Passed                                            |
| Financial / operational-security / env probes | 23 / 17 / 4 passed; debits equal credits          |
| Fresh migration and isolated restore          | 25 migrations; 82 tables; restored rows identical |
| Razorpay / Meta test mode                     | Blocked: credentials and public HTTPS URL needed  |

252 automated cases passed. Evidence: [test-results.json](evidence/phase4/test-results.json).

# Phase 4 final development validation - 5 November 2026

**Phase 4 INCOMPLETE. Phase 5 NOT READY.** Razorpay (4A) and WhatsApp (4B) integrations are implemented and the combined workflow (4C) passes with mock providers; there is no unresolved Critical or High defect. Actual provider verification is Blocked: Razorpay test mode (P4-R01-06) and Meta test mode (P4-W01-05) need test credentials and a public HTTPS URL. No live payment or customer message was sent. Checkpoints: `6bf44ab` (4A), `42415a9` (4B) and the commit containing this entry (4C).

- Required scenario: 500 pieces at 38 = 19000 invoice; 10000 cash plus a 5000 signature-verified gateway capture leaves 4000 outstanding (invoice and customer AR); invoice, payment-link and payment-confirmation WhatsApp messages carry correct values; the accountant sees VERIFIED, settlement pending then settled; owner dashboard sales +19000 and collections +15000; ledger balanced (P4C-01).
- WhatsApp outage leaves the verified payment posted and schedules a retry (P4C-02). H01/H02 stay blocked (P4C-03). Gateway captures never over-allocate (P4C-04).

| Check                                         | Actual result                                      |
| --------------------------------------------- | -------------------------------------------------- |
| Unit / integration / audit                    | 50 / 16 / 33 passed                                |
| Financial                                     | 76 passed (13 gateway, 9 WhatsApp, 4 combined new) |
| Browser (desktop Chrome + Pixel 7)            | 66 passed, 0 skipped/flaky                         |
| Lint, typecheck, format:check, build          | Passed                                             |
| Financial / operational-security / env probes | 23 / 17 / 4 passed; debits equal credits           |
| Fresh migration and isolated restore          | 25 migrations; 82 tables; restored rows identical  |
| Razorpay / Meta test mode                     | Blocked: no credentials                            |

241 automated cases passed. Failed attempts P4-DEF01-07 are documented in [UAT](UAT-Phase4.md). Evidence: [test-results.json](evidence/phase4/test-results.json). Decision and next steps: [Phase 5 readiness](PHASE-5-READINESS.md).

# Phase 4B WhatsApp integration checkpoint - 5 November 2026

**Phase 4B implemented and verified with mock providers. Meta WhatsApp test mode and Razorpay test mode are BLOCKED (no credentials). No live sending or payments. Phase 4C combined validation pending at this checkpoint. Phase 4 INCOMPLETE.** Builds on Phase 4A checkpoint `6bf44ab`.

- Meta Cloud API adapter and mock; versioned Owner-approved UTILITY templates; append-only consent with per-type preferences; transactional outbox for order, dispatch, delivery, invoice, payment, payment-link, reminder and statement messages; claimed sends with retry, dead-letter and unknown-outcome handling; signed inbound webhook with STOP/START, delivery statuses and conversation history; signed expiring invoice/statement links. Migrations `202611060002_whatsapp` and `202611060003_whatsapp_template_name` (25 migrations, 82 tables). See [implementation](PHASE-4-IMPLEMENTATION.md) and [UAT](UAT-Phase4.md).

| Check                                         | Actual result                                      |
| --------------------------------------------- | -------------------------------------------------- |
| Unit / integration / audit                    | 50 / 16 / 33 passed (5 new WhatsApp unit cases)    |
| Financial                                     | 72 passed (9 new WhatsApp cases)                   |
| Browser (desktop Chrome + Pixel 7)            | 66 passed, 0 skipped/flaky (4 new)                 |
| Lint, typecheck, format:check, build          | Passed                                             |
| Financial / operational-security / env probes | 23 / 17 / 4 passed; debits equal credits           |
| Fresh migration and isolated restore          | 25 migrations; 82 tables; restored rows identical  |
| Meta and Razorpay test mode                   | Blocked: no credentials; nothing sent to providers |

237 automated cases passed. Failed attempts P4-DEF05-07 are listed in UAT. Evidence: [4B results](evidence/phase4/test-results-4b.json).

# Phase 4A Razorpay integration checkpoint - 5 November 2026

**Phase 4A implemented and verified with the mock provider. Razorpay test-mode verification is BLOCKED (no `rzp_test_` credentials). Live payments not activated. Phase 4B (WhatsApp) not yet started at this checkpoint. Phase 4 INCOMPLETE.** Started from `d2e1ea8`; all Phase 1-3 code, migrations, H01/H02 holds and evidence preserved.

- Provider interface with Razorpay REST adapter and deterministic mock; payment links (full/partial, invoice or balance), cancellation, signed webhooks, durable event store with retry/dead-letter, provider refunds, settlement reconciliation with gateway fees. Additive migration `202611060001_payment_gateway` (23 migrations, 75 tables). See [implementation](PHASE-4-IMPLEMENTATION.md) and [UAT](UAT-Phase4.md).
- Captures post only from signature-verified events through the Phase 3B payment recipes (Dr GATEWAY_CLEARING / Cr ADVANCE, then invoice allocation); settlement Dr BANK net + GATEWAY_FEES / Cr GATEWAY_CLEARING. Gateway fee/GST treatment is provisional pending accountant approval.

| Check                                         | Actual result                                     |
| --------------------------------------------- | ------------------------------------------------- |
| Unit / integration / audit                    | 45 / 16 / 33 passed (4 new gateway unit cases)    |
| Financial                                     | 63 passed (13 new gateway cases)                  |
| Browser (desktop Chrome + Pixel 7)            | 62 passed, 0 skipped/flaky (4 new)                |
| Lint, typecheck, format:check, build          | Passed                                            |
| Financial / operational-security / env probes | 23 / 17 / 4 passed; debits equal credits          |
| Fresh migration and isolated restore          | 23 migrations; 75 tables; restored rows identical |
| Razorpay test mode                            | Blocked: no credentials; nothing sent to Razorpay |

219 automated cases passed. Failed attempts P4-DEF01-04 are listed in UAT. Evidence: [4A results](evidence/phase4/test-results-4a.json).

# Phase 3C complete for development acceptance - 5 November 2026

**Phase 3C COMPLETE for development acceptance. READY for Phase 4 development; Phase 4 has not started. Not production-ready.** All existing code, uncommitted Phase 3C work, applied migration bytes, historical H01/H02 holds and unrelated untracked `SKC.mp4` were preserved. No module was rebuilt and no credential-rotating provisioning was run.

## Work in this session

- Rebuilt the production bundle (the earlier build predated the closing hydration fix), then reran every gate against one stable production server; no build ran during browser tests.
- C3-DEF06: PDF visual inspection showed report warnings printed as a raw JSON array. The PDF export now renders each warning as an HTML-escaped list item; CSV output is unchanged. Added REP-UNIT-04. No test was removed, skipped or weakened.
- Documentation formatting: Prettier normalised eight docs (CRLF line endings and table padding). Text content was verified identical after removing whitespace.
- `verify-runtime-environment.mjs` writes to Phase 2.1 evidence; that file was backed up and restored byte-identical, with the Phase 3C copy saved as `evidence/phase3c/environment.json`.

## Executed verification

| Check                                        | Actual result                                                 |
| -------------------------------------------- | ------------------------------------------------------------- |
| Unit                                         | 41 passed                                                     |
| Native integration                           | 16 passed                                                     |
| Targeted audit/historical                    | 33 passed                                                     |
| Financial integration                        | 50 passed                                                     |
| Browser, desktop Chrome and Pixel 7          | 58 passed; 0 failed, skipped or flaky                         |
| Lint, typecheck, format:check, build         | All passed (exit 0)                                           |
| Financial source/balance/permission probes   | 23 passed; 5648 journal lines, debits equal credits           |
| Operational integrity/security probes        | 17 passed, including applied migration checksums              |
| Runtime environment and built-bundle secrets | 4 passed; evidence files scanned, 0 configured private values |
| Fresh migrations and isolated restore        | 22 migrations; 66 tables; all restored rows identical         |
| PDFs                                         | Report and receipt PDFs regenerated and visually inspected    |

**198 automated test cases passed** (41 + 16 + 33 + 50 + 58), plus 44 database/environment probes. Failed earlier attempts C3-DEF01 to C3-DEF06 are documented in [UAT](UAT-Phase3.md) and not counted. Machine-readable summary: [test-results.json](evidence/phase3c/test-results.json).

## Remaining scope

Production-only checks C-M01 to C-M06 remain Not Tested: physical cash/denominations, real bank/receipt evidence, accountant policy and tax sign-off (profit is provisional), physical stock with original H01/H02 still FLAGGED and billing-blocked, real phones/printers, and production security/malware/retention/backup/load/pilot. `operating-profit-render.png` is the earlier pre-fix render; the regenerated `operating-profit.pdf` is current.

Next authorised step: a separately authorised Phase 4 start from this checkpoint. Keep the invoice-readiness gate, immutable journals, closed-date protection and least-privilege runtime. Do not activate live payment, messaging or paid AI integrations without that authorisation.

# Phase 3C final regression work - 5 November 2026

Expense payout browser test exposed an unset asynchronous cash-payer default; fixed with explicit cash/bank funding mode and authenticated cash custody. New bank expense/reimbursement test passes; current financial suite50passed.40unit/16integration/33audit also pass. Source/global financial23 and operational/security17 probes pass. Latest production build passes.

Full browser rerun is still in progress, not yet accepted. Login fallback now explicitly POSTs with a JavaScript-disabled regression (no credentials in URL). Its first run failed on desktop and mobile only because Playwright text locators ignore <noscript> content (C3-DEF05); the element-based assertion now passes 2/2, the foundation auth suite passes 16/16 and permissions unit passes 10/10 against the current production build. Closing date input was usable before hydration; it could revert to today. Added initial loading disable and snapshot-date match gate before any closing action, plus submitted date assertion. Database blocked the attempted incorrect close; a synthetic current-day REVIEW/count history remains preserved, not erased. The fixed closing UI still needs a rebuilt stable-server test. Do not run next build while browser tests are using the same .next output. No phase-complete claim until all regressions pass. Final restore/fresh-migration check, updated UAT and checkpoint remain pending.

# Phase 3C resumed validation - 5 November 2026

Preserved `46f85bb`, closing checkpoint `7a8e4cc`, all uncommitted reporting work and unrelated SKC.mp4. Expense, closing and reporting implementations now exist; acceptance remains pending. Native PostgreSQL restarted and recovered retained local data without reset. The interrupted lint/finance commands failed before execution because local executable wrappers were unavailable; npm configuration is normal (bin-links=true, default script shell). Wrappers are now present and lint rerun passes. The earlier npx formatting attempt tried the registry and failed TLS verification; local `npx.cmd --no-install prettier` now succeeds without changing certificate security.

First browser run: 52 passed, 4 failed in new expense/closing cases due duplicate dialog handlers in the test harness. Replaced per-submit listeners with one handler per page; assertions retained. Final production build and complete rerun pending. Financial source probes previously passed23; rerun after final tests. No Phase3C completion or Phase4 readiness claim until final gates pass. Next: resolve any final regressions, independent restore/migration validation, PDF visual verification, UAT and safe checkpoint. Current additive migration count22; applied SQL bytes preserved.

# Phase 3C continuation - 5 November 2026

Preserved checkpoint46f85bb and uncommitted closing work. Native DB restarted without reset. Resumed finance baseline41 cases passes. Closing migration006 was already applied; additive202611050001 fixes a count-trigger alias collision and requires explicit warning acknowledgement. Both new closing integration scenarios now pass:13000 expected/12800 counted/200 suspense with unchanged receipts; idempotency, concurrent close, independent counts, closed-date rejection and Owner reopening. Closing screens/API implemented; type/lint validation and browser acceptance remain pending. Next: financial reporting/dashboard/exports then full regressions and UAT. Phase3C INCOMPLETE; Phase4 NOT READY. No original migration bytes or historical evidence changed.

# Phase 3C in progress - 4 November 2026

Baseline ce06103 confirmed; only unrelated SKC.mp4 untracked. Baseline36 finance and33 audit tests pass. 3C.1 expense schema/service, category policies, immutable revisions, approval/posting, private evidence, employee reimbursements and supplier payouts implemented; migration005 applied (18 total). Targeted finance41 tests pass, including36 prior cases. Expense screens/API implemented; UI acceptance remains pending. No3C completion or Phase4 readiness claim. Next: validate static checks, checkpoint3C.1, then daily closing and reporting; retain all existing evidence and original historical holds. See PHASE-3C-IMPLEMENTATION.md.

# Phase 3B complete for development acceptance - 4 November 2026

**Phase 3B COMPLETE. READY for Phase 3C development; Phase 3C has not started. Full Phase 3 and Phase 4 remain incomplete. Not production-ready.** Continued the interrupted work after checkpoint `a0884df`, preserving completed3A, prior applied migrations, historicalH01/H02 and unrelated untracked `SKC.mp4`.

## Completed work

- Verified/pending/rejected/reversed cash, UPI, bank and gateway-placeholder records; mixed receipts, partial/multiple allocations, advances, refunds and linked corrections using the original balanced journal subsystem.
- Mobile denomination counter, scoped driver/customer histories, full-balance handover reservations, independent counts, Owner variance approval, deposit clearing/verification, custody/reconciliation and receipt PDFs. Four additive Phase3B migrations;17 total,55 tables.
- Resumed fixes: accessible select labels; live declared-amount callbacks; refresh invoice balances after allocation; DB rejection of missing denomination counts and withdrawals dated before funding. Existing3A posting-readiness gate and operational controls retained.
- Required example:500 pieces at38 ->19000 invoice;10000 cash from10x500+25x200;5000UPI remains pending until independently verified. Outstanding9000 after cash allocation,4000 after verifiedUPI allocation. Handover differences never alter customer credit.

## Executed verification

| Check                                        | Actual result                                        |
| -------------------------------------------- | ---------------------------------------------------- |
| Unit                                         | 37 passed                                            |
| Native integration                           | 16 passed                                            |
| Targeted audit/historical                    | 33 passed                                            |
| Financial integration                        | 36 passed (18 billing +18 payments)                  |
| Browser, desktop Chrome and Pixel7 emulation | 50 passed,0 skipped/retries/flaky                    |
| Lint, typecheck, production build            | Passed; build exit0 explicitly captured              |
| Financial source/balance/permission probes   | 19 passed                                            |
| Operational integrity/security probes        | 17 passed                                            |
| Fresh migrations and isolated restore        | 17 migrations;55 tables identical                    |
| Browser private-value scan                   | 43 files,0 configured-secret matches                 |
| Receipt PDF                                  | Generated, digitally rendered and visually inspected |

**172 distinct automated test cases passed.** Earlier failed/interrupted attempts are documented, not counted as passes. Final formatting and checkpoint checks are recorded in [evidence](evidence/phase3b/test-results.json). Previous phase evidence remains unchanged; fresh rerun PDFs/screenshots go tophase3b. No tests deleted/skipped/weakened.

The earlier status1 artifact lookup was a missing-file command. A separate real PAY-UI-01 timeout was fixed with explicit labels; the final50-case browser run passes. Native diagnostic stderr also caused a misleading redirected PowerShell build status; explicit `$LASTEXITCODE` confirms0. Optional PDF text extraction tools were unavailable; rendering and visual inspection succeeded and are the claimed PDF checks.

## Remaining scope and exact next step

No unresolved Critical/High defect was found in executed3B acceptance. Remaining production gates are physical cash/bank evidence, accountant policy approval (including full-balance handovers, terminal rejection and suspense), real-device/printer testing, production security/load/restore and pilot acceptance. Rejected payment references stay reserved; no silent reopen. Evidence is restricted text references, not file uploads. Full-balance handovers and current 50-row lists are documented constraints. Cash-difference accounting disposition, cash expenses, supplier disbursement, daily closing and profitability remain broader3C scope. Source inventory financial treatment retains3A limitations.

Next authorised development phase: inspect this checkpoint, validate business/accountant policies, then implement3C expenses and supplier disbursements on the existing journal/custody controls, followed by closing and reports. Do not activate Phase4 integrations. Local startup: `npm.cmd run db:native`, `npm.cmd run build`, `npm.cmd run start`; browser tests use `PLAYWRIGHT_CHANNEL=chrome`. Routine startup must not run credential-rotating provisioning. Current migrations already applied; fresh setup requires migration credentials outside runtime deployment.

Final Phase3B checkpoint is the commit containing this entry (`git --git-dir=.local/checkpoint.git --work-tree=. log -1`). Earlier checkpointa0884df retains3B.1. [Implementation](PHASE-3-IMPLEMENTATION.md), [current UAT](UAT-Phase3.md), [Phase4 gate](PHASE-4-READINESS.md).

# Progress — 3 November 2026: Phase 3A verified

**Phase 3A complete for development acceptance. Phase 3B/3C are not started; Phase 3 overall and Phase 4 are NOT READY. Not production-ready.** Continued the interrupted working tree after checkpoint `dfc1a2a`; retained existing migrations, operational features, evidence and original untracked `SKC.mp4`.

Current references: [implementation](PHASE-3-IMPLEMENTATION.md), [UAT](UAT-Phase3.md), [Phase 4 decision](PHASE-4-READINESS.md), [test evidence](evidence/phase3/test-results.json). Earlier dated status below is historical and does not override this section.

## Completed in 3A

- Eight working financial sections: invoice creation/preview/details/history and PDFs; customer/supplier ledgers; source inventory recognition; journals/reversals; trial balance; ageing; Owner billing/tax settings. CSV statements and trial balance included.
- Decimal-safe invoice posting from verified piece/KG deliveries, discounts/configured tax, partial billing, atomic numbering, immutable snapshots and canonical posting readiness evidence. `requireInvoiceReadyDelivery` runs per line inside every posting transaction; DB triggers independently enforce the gate and quantity/cost limits.
- Balanced source-linked journals, controlled openings and payable recognition, value-only credit notes, dependency-safe Owner reversals, active recognition replacement and stable retry IDs. No payment or realised-profit claims are inferred from invoices.
- Six additive migrations 001–006 dated 20261103, 13 total; 47 public tables verified on restore. Runtime least-privilege preserved. H01/H02 originals remain FLAGGED and billing-blocked; corrected-KG regression uses only fresh synthetic fixtures.
- Continued saved implementation by adding corrected-KG proof/immutability and UTC-clock regression cases, hiding posting cost evidence from Sales, showing reversed credit status, fixing section navigation and correcting the provisioning grant list to retain narrow financial UPDATE privileges.

## Executed verification

| Check                                              | Actual result                                           |
| -------------------------------------------------- | ------------------------------------------------------- |
| Unit                                               | 33 passed                                               |
| Native integration                                 | 16 passed                                               |
| Targeted audit/historical                          | 33 passed                                               |
| Financial integration                              | 18 passed                                               |
| Full browser desktop/Pixel 7 emulation             | 42 passed, no retries/skips                             |
| Final finance browser recheck after navigation fix | 4 additional executions passed                          |
| Lint, typecheck, formatting, production build      | Passed                                                  |
| Financial reconciliation/privileges                | 11 probes passed                                        |
| Operational stock/security/migration integrity     | 17 probes passed                                        |
| Fresh migrations / isolated restore                | 13 migrations; 47 tables with identical rows/hashes     |
| Built browser secret scan                          | 40 JavaScript files; 0 configured private-value matches |

Total distinct automated suite executions: **142 passed**; an additional four finance browser executions pass after the visual correction. No test was deleted, skipped or weakened. Initial failures are retained in evidence. PDF digitally rendered and visually inspected; this is not physical-printer acceptance.

Resume setup initially failed because PostgreSQL was stopped; the retained cluster restarted without reset. HIST-12 then exposed a late-evening timezone defect: trigger defaults used local time while Prisma timestamps represented UTC. Migration 006 and explicit UTC connections fix new writes; all targeted cases and FIN-18 now pass. Original timestamps are preserved; pre-fix synthetic intraday provenance requires care. First restore comparison differed only in timestamptz text formatting for `_prisma_migrations`; canonical UTC comparison now matches all 47 tables, with failure evidence retained. Early source/alias SQL issues were corrected through additive migrations 002/003.

## Remaining scope and risks

- **3B pending:** verified/pending payments, mixed/partial payments, advances/allocations, denomination counting, driver cash custody, independent handover, bank deposits and payment reversals. The INR19,000 example is verified only through invoice creation; INR10,000 cash + INR5,000 UPI to INR4,000 outstanding remains Not Tested.
- **3C pending:** expenses/approvals, financial waste/stock-adjustment treatment, full profitability/reporting, reconciliation and daily closing. Financial INVENTORY is recognised costs less invoiced COGS, not a complete physical-stock valuation.
- 33 synthetic invoices predate postingEvidence and remain immutable with null proof; no retrospective evidence is invented. New posts capture quantity/cost/review references. H01/H02 sources remain unchanged.
- Real tax/HSN and accountant policy approval, real phones, printer, physical stock/openings, production security/load/recovery and pilot acceptance remain Not Tested. Deferred F13/F15/F18 production limits remain documented. No live payment, messaging or paid AI service was used.

## Exact next step and local commands

Stop at this 3A checkpoint. Next increment: Phase 3B payment state/ledger/allocation design with tests, then denominations and independent custody verification. Preserve readiness/source guards. Do not begin Phase 4 while 3B/3C gates remain open.

Start: `npm.cmd run db:native` if stopped; `npm.cmd run db:migrate`; `npm.cmd run build`; `npm.cmd run start`. App: http://127.0.0.1:3000/finance/invoices. Runtime uses UTC and `skchicken_runtime`; do not rotate credentials for routine startup. PDFs need installed Chrome or `PDF_BROWSER_CHANNEL`. Verification adds `npm.cmd run test:finance`; browser uses `PLAYWRIGHT_CHANNEL=chrome`. Evidence verifiers use `VERIFICATION_EVIDENCE_DIR=docs/evidence/phase3`.

Checkpoint uses `git --git-dir=.local/checkpoint.git --work-tree=.` and message **Complete Phase 3A billing and accounting with verified delivery gates**. Obtain its ID from the latest Git log; it cannot be embedded in its own content. No environment files, generated output, backups, browser auth state or `SKC.mp4` belong in the checkpoint.

## Earlier completed phases

# Progress - 1 November 2026: Phase 2.2 verified

**READY FOR PHASE 3 DEVELOPMENT. Not production-ready. Phase 3 has not started.** Continued from `818686f` and the preserved interrupted changes without rebuilding existing modules. The user's Phase 2.2 instruction accepts verified non-destructive exception controls for development readiness. Current sources: [remediation](PHASE-2.2-REMEDIATION.md), [UAT](UAT-Phase1-2.md), [readiness](PHASE-3-READINESS.md), [test evidence](evidence/phase2.2/test-results.json).

- Implemented immutable provenance, captured historical exceptions, Owner-only review/correction/rejection/quarantine and a fail-closed billing gate. Source values and approvals remain intact. Correction moves preserve lots/costs; returns require separate receipt. Concurrent review/retry controls and database triggers prevent duplicates.
- Original H01/H02 are proven automated audit fixtures, remain FLAGGED, and cannot supply authoritative billing quantities. No real measurement or approval is invented. Unknown origin remains protected as potentially real. No business record was destructively corrected.
- Added responsive `/exceptions`, read-only Accountant inspection, server-side permission enforcement, audit evidence and live stock/dashboard holds. Order/delivery projections use net ledger quantities; completed trips stay terminal.
- Added seventh migration `202610310004_historical_review`; old applied SQL bytes preserved. Runtime remains `skchicken_runtime`. No secrets or accounting/integration features added.
- Final executed tests: **27 unit + 16 integration + 33 targeted + 38 browser = 114 passed**, zero failed/skipped/flaky. All original assertions retained. Lint, types, formatting and production build pass; 17 DB security/integrity probes pass. All seven migrations apply fresh; all 35 restored tables match row hashes/counts.
- Recovery verifier initially compared changing session tables; preserved failure evidence, fixed comparison to a shared exported snapshot, and reran successfully. Initial new-test lookup/import errors were also fixed; no tests weakened or skipped.
- Development blockers: Critical 0, High 0. Closed totals C1/H6/M6/L2; Medium F13/F15/F18 remain deferred. UAT N02-N08 remain Not Tested for real devices, printing, stocktake/pilot, production security/capacity, later phases and genuine business Owner decisions.

Next steps: retain all source holds; do not infer approval. When separately requested, design Phase 3 billing/ledger rules and require `requireInvoiceReadyDelivery` within every posting transaction, with authoritative quantity and review/source references. Agree tax classifications/rates and accounting/cash-denomination rules before implementing them. Complete the documented real-world/security/recovery gates before production.

Local commands: `npm.cmd run db:native` (only if stopped), `npm.cmd run db:migrate`, `npm.cmd run build`, `npm.cmd run start`; tests use `PLAYWRIGHT_CHANNEL=chrome`. Do not re-provision runtime credentials routinely. Git checkpoint message: **Complete Phase 2.2 historical exception controls and verify development readiness**; obtain its ID with `git --git-dir=.local/checkpoint.git --work-tree=. log -1 --oneline`. Original `SKC.mp4` remains untouched/untracked. No environment files, backups, generated files or browser authentication state belong in the checkpoint.

## Historical progress (superseded by Phase 2.2 above)

# Progress - 31 October 2026

**Phase 2.1 remediation implemented and regression-tested; formal acceptance BLOCKED / NOT READY for Phase 3.** Starting checkpoint was `02f3ed8`; no earlier remediation existed. Phase 3 remains unstarted.

Current details: [remediation](PHASE-2.1-REMEDIATION.md), [UAT](UAT-Phase1-2.md), [readiness](PHASE-3-READINESS.md). All seven Critical/High new-write defects have fixes; two historical audit records still require approved disposition. Formal closure: Critical 0/1, High 5/6, Medium 6/9, Low 2/2 (closed/total). The remaining Critical and High are partial historical closure, not unguarded new writes.

- Added service/DB KG consistency, Owner-only loss verification, immutable allocated receipt/movement costs, terminal trip guards, lot/product and posted-source protections, direct-DB availability controls.
- Runtime now uses skchicken_runtime, with no superuser/DDL/TRUNCATE/cost-update access. Migration/bootstrap secrets are isolated in ignored .env.admin; .env has no administrative DB password. Prisma CLI explicitly loads admin configuration; application runtime does not.
- Fixed cancellation evidence, open-purchase deactivation, search/pagination, visible device storage errors and saved-on-server cleanup errors, catalog truncation, audit evidence navigation and two wording defects. Grouped reports reduce ledger scanning; global write lock retained.
- Executed 27 unit, 16 native integration, 21 targeted and 30 browser tests successfully. Original nine targeted failures and two browser failures now pass. Lint/types/format/build results are captured in the current evidence. No original assertions removed or weakened.
- Six migrations applied, including three additive remediation migrations. Current DB inspection: 12 checks pass, no negative availability, no mismatched stock lots, receipt allocations and cost buckets reconcile. Fresh migration chain passes; isolated restore has identical rows/hashes across 32 tables.
- Existing synthetic historical blockers remain: KG delivery cmvuw88as003dqk7gm4woazyz (10 recorded / 9 measured); loss discrepancy cmvuw882z000zqk7gjocx2i14 (driver-approved). Detection/warnings implemented; source rows retained. No approval or physical measurement fabricated.
- Remaining nonblocking F13/F15/F18: mobile detail usability, production nonce CSP/ingress, workload benchmarks. Real phones, printers, stocktake and production pilot are Not Tested.

Next session: read the remediation/readiness/UAT documents, obtain the historical disposition policy, implement an append-only review/correction or approved fixture archival that preserves evidence, execute it and rerun checks. Do not edit immutable rows or skip historical gates to obtain readiness. No Phase 3 work until formal closure.

Git uses `git --git-dir=.local/checkpoint.git --work-tree=.`. Final checkpoint message: `Remediate Phase 2.1 controls and retain historical readiness blockers`. SKC.mp4 is untouched/untracked; no secrets or backup files are committed. See git log for the checkpoint ID.

## Resume verification, 31 October 2026 evening

The usage interruption stopped local processes, not repository work. Git status and all uncommitted changes were inspected and preserved. Native PostgreSQL completed crash recovery; the production build was rebuilt and tests rerun under the restricted runtime role. Latest results: 27 unit + 16 integration + 21 targeted + 30 browser = 94 passed, no failed/skipped cases. The added browser assertion also verifies a failed save cannot show success and a retry reuses its request ID. Independent database checks pass; environment setup refuses overwrite, separates secrets, and the built browser JavaScript contains no configured private values.

Final evidence is in docs/evidence/remediation. A disposition question for H01/H02 is pending (quarantine synthetic fixtures while retaining evidence, or retain blocked for manual Owner review). No response or approval has been inferred; no historical rows were changed. Readiness remains NOT READY. The next dependent implementation is the chosen disposition, not Phase 3.

## Historical audit and Phase 2 development record

The following dated results are retained as history; current status above supersedes them.

# Progress - 30 October 2026

**Independent audit update: NOT READY for Phase 3.** The implementation exists and normal workflows pass, but the 30 October source/database/browser review found one Critical, six High, nine Medium and two Low findings. New targeted tests have 9 failures and 3 passes; new browser checks have 2 failures and 6 passes. Phase 3 remains unstarted. See [PHASE-1-2-AUDIT.md](PHASE-1-2-AUDIT.md), [UAT-Phase1-2.md](UAT-Phase1-2.md) and [PHASE-3-READINESS.md](PHASE-3-READINESS.md).

The development completion record below describes the earlier, narrower acceptance scope; its blanket readiness implications are superseded by the audit. Existing 27 unit, 16 integration and 20 browser tests passed again during the audit, as did lint, types and production build. Passing those tests does not resolve the new boundary failures. No application module or migration was rewritten during the audit; only tests, evidence and documentation were added.

## Implemented

- Customers with multiple addresses, contact/GSTIN fields, controlled deactivation, owner-only credit terms and customer-specific valid-date rates. No opening financial balances are posted.
- Suppliers and supplied-product rates; piece/kg products with immutable units and audited default-rate revisions.
- Order booking, rate locking, owner-approved confirmed amendments, retained history, reservations/backorders, partial fulfilment and guarded cancellation/status transitions.
- Purchase drafts/amendment history, actual partial goods receipts, discrepancies, lots and purchase costs. Drafts create no stock or payment entries.
- Append-only stock ledger with warehouse/reservation/transit/return/delivered/waste separation, FIFO lot cost, opening stock, owner-approved losses/adjustments and reconciliation.
- Multi-order trips, driver assignment, dispatch plans, atomic loading, printable summaries and idempotent posting.
- Mobile driver delivery outcomes, acknowledgement, partial/rejected delivery, unresolved shortage custody, owner resolution and saleable/damaged return receipt. Offline device drafts on already loaded screens support explicit retry after reconnecting.
- Actual database dashboards and all operational screens/APIs with role checks, validation, versions, transactional audit and duplicate protection. Accountant trading access is read-only.
- Additive migrations, optional repeat-safe sample master seed, native database helper, test suites and ten-scenario UAT evidence.

## Measured validation

| Check                                       | Result                                                                                                 |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| ESLint and TypeScript                       | Passed                                                                                                 |
| Vitest unit                                 | 27 passed                                                                                              |
| Native PostgreSQL integration               | 16 passed (4 foundation, 12 trading including all 10 UAT scenarios)                                    |
| Playwright                                  | 20 passed: 14 foundation regressions plus 6 trading checks across desktop Chrome and Pixel 7 emulation |
| Production build                            | Passed, Next.js webpack with local WASM compiler                                                       |
| Prisma migration status                     | All 3 migrations applied, schema up to date                                                            |
| Fresh native deployment and Phase 1 upgrade | Passed; existing user/audit values preserved on upgrade                                                |
| Dependency audit                            | 0 known vulnerabilities; registry verified using system CA trust                                       |
| Formatting                                  | Passed                                                                                                 |

The key stock scenario received 1,000 pieces, reserved and loaded 500, delivered 480 and physically receipted 20 saleable returns in the test workflow. Final available warehouse stock: 520. Delivered: 480. Transit/return-pending/unexplained ledger difference: zero. Native concurrency tests allowed only one competing dispatch and reserved at most available stock. Browser tests exercised actual forms, server APIs and database persistence.

See [UAT-Phase2.md](UAT-Phase2.md), [integration evidence](evidence/phase2-integration.json), [migration preservation evidence](evidence/native-upgrade.json) and screenshots in evidence/. Test timestamps and fixture IDs are retained; dashboard totals change as subsequent tests add records.

## Environment and checkpoints

The existing project was inspected before extension and its original lint/types/14 unit/4 integration/build/14 browser baseline passed. The original SKC.mp4 is untouched. The environment blocks writes to .git/index.lock, so a valid separate Git repository is maintained at .local/checkpoint.git; Phase 1 checkpoint a6b5941 precedes Phase 2 edits. Use git --git-dir=.local/checkpoint.git --work-tree=. log to inspect history.

Native PostgreSQL 16.15 was discovered outside PATH at C:/Program Files/PostgreSQL/16/bin. A separate development cluster in .local/native-pgdata listens only on 127.0.0.1:5434, database skchicken_phase2. The old PGlite data is preserved. This resolves the inherited Phase 1 native-migration acceptance blocker. PGlite is not used for Phase 2 acceptance because its protocol/portal behaviour failed under the expanded browser workload.

No credentials, sessions, local databases or generated client/build files are committed. Tests use synthetic records and the ignored local seed password. No live gateways, messaging or paid AI were invoked.

## Known limitations and deferred verification

- The earlier no-critical-failure assessment is superseded by the independent audit; contradictory KG quantities and additional High findings remain open. Physical printer, real-phone field testing, independent stocktake and business-owner pilot sign-off are **Not Tested**; see the explicit UAT table.
- Device drafts require an already loaded screen and device storage. No offline login/reload, service worker, installable PWA or background sync. Acknowledgement is a recorded name, not a digital signature or photo.
- Lists paginate 50 records. Master-selection catalogues load up to 1,000 active entries; larger catalogues need searchable/paginated selectors before use. Dispatch planning has order-reference/customer search to reach older orders. Customer/supplier detail shows recent history; full order/purchase lists remain searchable and paginated.
- Trading writes deliberately serialize on one database lock for correctness in a single business. High-throughput/load benchmarking is not complete.
- The installed pg driver emits a forward-looking query-concurrency deprecation warning in tests; pinned pg 8 execution passes. Review adapter/driver compatibility before a pg 9 upgrade.
- Windows build uses ignored Next WASM fallback flags. Tailwind 3, Vite 7 and ESLint 9 are compatible pinned tooling choices here; ESLint 9 is marked unsupported by npm. Review tooling upgrades and use normal native SWC for deployment. No installed package sources were patched.
- Production database privileges/TLS, nonce CSP, recovery/MFA policy, backup/restore rehearsal, monitoring and security/load review remain Phase 6 gates. Local tests use an administrative database role.
- GST classification/tax policy, ledgers, invoicing, denomination cash, customer balances, payments, reconciliation and profit calculations remain Phase 3. No provisional order value is treated as revenue collected or realised profit.

## Historical continuation review before independent audit

Reviewed the existing implementation, command APIs, permissions, database migrations and UAT evidence without restarting the project. All requested Phase 2 modules have working screens and backend operations; no remaining Phase 2 module is a UI-only placeholder. The most recent full browser run passed 20/20 in 58.4 seconds after correcting stock-screenshot readiness and adding dispatch order/trip search. Full measured results and screenshot links are in [verification-results.md](verification-results.md).

| Screen / flow                                      | Route                 | Status      |
| -------------------------------------------------- | --------------------- | ----------- |
| Customer list, form, addresses and history         | /customers            | Implemented |
| Supplier list, form, supplied products and history | /suppliers            | Implemented |
| Product list and form                              | /products             | Implemented |
| Customer/default rates and revision history        | /rates and /products  | Implemented |
| Order booking, list, details, amendment and status | /orders               | Implemented |
| Purchase entry and actual goods receipt            | /purchases            | Implemented |
| Stock overview and movement ledger                 | /stock and /movements | Implemented |
| Dispatch planning, loading and printable summary   | /deliveries (Owner)   | Implemented |
| Assigned driver deliveries and device drafts       | /deliveries (Driver)  | Implemented |
| Delivery history, returns and shortage resolution  | /delivery-history     | Implemented |
| Role-specific operational dashboard                | /dashboard            | Implemented |

Implementation checkpoint: 9aeab5b in .local/checkpoint.git. Only the original untracked SKC.mp4 remains outside the application history. The application is available locally at http://127.0.0.1:3000 while its server is running. Remaining manual acceptance and production gates are explicitly Not Tested above and in the UAT checklist. Phase 3 remains unstarted.

## Audit remediation backlog

1. Establish a single authoritative KG quantity (Critical F01).
2. Resolve driver loss approval, cost rounding, completed-trip reopening, database product/lot and historical cost protections, and least-privilege runtime verification (High F02-F07).
3. Retain cancellation reasons and handle device storage failures accurately; fix or explicitly triage other Medium/Low findings (F08-F18).
4. Re-execute all expanded suites and refresh UAT before proceeding. New failing regression assertions remain enabled; `npm run test:audit` and the expanded `test:e2e` currently return nonzero.

All 14 screen routes were checked in desktop/mobile emulation. Manual phones/printers, fresh restore/upgrade replay, real stocktake, full accessibility and production security remain Not Tested in this audit. Detailed results, limits and evidence are in the three audit deliverables above.

## 17 November 2026 - Phase 5 Ask AI and Phase 6 free production

- **Phase 5:** Owner-only Ask AI at `/ask` ([PHASE-5-IMPLEMENTATION.md](PHASE-5-IMPLEMENTATION.md)).
  - Free Gemini API.
  - Read-only report and search tools.
  - Dated source references under every answer.
  - English, Hindi and Hinglish.
  - Tests AI-01 to AI-05 and unit tests.
- **Phase 6:**
  - Installable PWA with a service worker that serves only an offline page and never caches business data.
  - `npm run production`: crash restart, worker every 3 minutes, daily backup.
  - `npm run db:backup`.
  - macOS launchd service.
  - Free deployment guide using Tailscale Funnel ([PRODUCTION-FREE.md](PRODUCTION-FREE.md)).
- Next.js upgraded 16.4.3 → 16.4.6 for advisory GHSA-mfr8-8qww-v76h. `npm audit` reports 0 vulnerabilities.
- **Verification:**
  - Typecheck, lint, build: pass.
  - Unit: 55/55.
  - Finance suite on the test database: 88/91. The 3 failures (FIN-02, FIN-10, P4C-03) need the original Windows historical H01/H02 records.
  - Browser (Playwright) on the test database: 71/76. The 5 failures were already failing on the original commit 6caf4d9: 4 HIST-UI tests need the Windows historical fixtures, and REM-UI-01 on mobile is timing-flaky. The run needs mock `RAZORPAY_*` and `WHATSAPP_APP_SECRET` values in the environment.
  - Fixed 2 browser failures that were already on the original code: the empty toast container no longer duplicates `role=status`, and UI-01 retries Ctrl+K until hydration attaches the shortcut.
  - Backup restore listing: 82 tables.
  - Ask AI checked in the browser at desktop and phone widths.
- **Still open:**
  - Real Meta WhatsApp and Razorpay test-mode runs (P4-W01..05, P4-R01..06).
  - Real-device and printer pilot, accountant sign-off, nonce CSP, load testing.

## Simple delivery book (20 November 2026)

The client found the full system too complex. The default mode now starts at delivery and replaces the paper receipt book ([SIMPLE-FLOW.md](SIMPLE-FLOW.md)). The older modules are hidden, not removed: `APP_MODE=full` shows them again.

- **Driver:**
  - Today screen.
  - Signed receipt: shop → kg → own shop rate → cash / UPI / cash + UPI / pay later → shop owner's finger signature.
  - Collect due, expenses (petrol, food, toll, repair, other; optional bill photo), my cash, hand over cash.
- **Owner:**
  - Today: kg, sales, cash, UPI, new credit, total shop dues, a card per driver, handovers to confirm.
  - Receipts with filters, shops (rate, old due, statement), drivers (advances, handovers, expenses, add/turn off logins).
  - Ask AI reads the new `get_delivery_book` tool.
- **Cash in hand** = advances + cash collected − expenses − handovers the owner confirmed.
- **WhatsApp:**
  - New `DELIVERY_RECEIPT` message with a link where the shop views and confirms the receipt. A reply of OK / Confirm (or the quick-reply button) also confirms it.
  - Due payments reuse `skc_payment_confirmation`.
  - The template `skc_delivery_receipt` was submitted to Meta on 20 Nov 2026 and is PENDING.
  - The 7 earlier templates are APPROVED.
  - A real payment confirmation was sent in Meta test mode to the owner's test phone on 20 Nov 2026.
- **Data:**
  - Migration `202611200001_delivery_book`: ShopRate, DeliveryReceipt, DuePayment, DriverExpense, DriverCash, `Customer.openingDue`.
  - Rows are never deleted. The owner cancels with a reason.
  - The runtime role can update only the confirmation and cancellation columns.
- **Demo:** `npm run demo:share` seeds a week of the delivery book (12 shops, 3 drivers).
- **Ask AI:** a model that answers "busy" is skipped for 5 minutes, so busy periods no longer slow every question.
- **Verification:**
  - Typecheck, lint, build: pass.
  - Unit: 64/64.
  - Finance suite: 96/99. The new BK-01..08 all pass; the same 3 historical-fixture failures remain.
  - Layout audit (`scripts/layout-audit.mjs`, 18 delivery-book screens × 6 widths, 320–1440 px): 0 issues.

### Owner entry (20 November 2026)

Some drivers cannot type, so the owner can enter everything for them.

- **Records for a driver:** receipts, due payments and expenses can be entered for any driver (or the owner himself), up to 60 days back. Future dates are refused.
- **Paper receipts:** a receipt from the paper book can be marked "Signed on paper", with an optional photo of the paper, instead of a finger signature. Each such receipt shows who entered it.
- **Cash:** cash on owner-entered records counts in that driver's cash in hand.
- **Drivers:** still enter only their own records, for today, with a finger signature.
- **Shortcuts:** the owner's Today screen has New receipt, Collect due, Driver expense and Advance / cash buttons. Each driver's page has "Receipt for …" and "Expense for …".
- **Migration** `202611200002_owner_entry`: the signature is optional when `paperSigned` is set, plus `paperPhoto` and `enteredBy` (receipts and due payments).
- **Verification:**
  - Finance suite: 98/101 (new BK-09, BK-10 pass; same 3 historical failures).
  - Browser: delivery-book, foundation and UI-shell suites 26/26.
  - Layout audit: 0 issues.

### Owner can do everything end to end (23 November 2026)

- **Owner rights:** the owner can do every delivery-book action a driver can, for any driver or himself, including advances and cash handovers dated up to 60 days back.
- **Confirm by phone:** he can mark a receipt as "Shop confirmed (by phone)" (`confirmedVia = OWNER`) when the shop agreed by phone or in person.
- **Dates in lists:** cash and due-payment lists show the chosen business day rather than the day the entry was typed.
- **Migration** `202611230001_owner_confirm`.
- **Verification:**
  - Finance suite: 99/102 (BK-11 new; same 3 historical failures).
  - Browser: delivery-book, foundation and UI-shell suites 26/26.
  - Unit: 64/64.

## Receipt settings, UPI QR, vehicle numbers and payroll (25 Nov 2026)

From the client's voice notes. Migrations `202611250001_settings_payroll` and `202611250002_settings_upi_check` (PostgreSQL allows at most 255 regex repetitions). New pages `/settings` and `/staff`, `/staff/[id]`; details in SIMPLE-FLOW.md. Verified: unit 67/67; delivery-book finance 13/13 (new BK-12 settings and vehicle, BK-13 payroll); delivery-book browser 4/4 (run with `BETTER_AUTH_URL=http://127.0.0.1:3000`, because the local `.env` value is `http://127.0.0.1:300`); layout audit 0 issues at 320–1440px including the new pages; lint, typecheck and build clean.
Follow-up the same day (client answers): migration `202611250003_purchases_absent_cut` (BookPurchase table, Staff.absentCut); per-driver vehicle removed; purchases, profit & shrinkage pages. Verified: unit 69/69; delivery-book finance 15/15 (BK-14 absent cut, BK-15 purchases/profit/shrinkage); delivery-book browser 4/4; layout audit 0 issues for /buy, /profit, /staff, /today; lint, typecheck, build clean.
Ask AI saved chats (25 Nov 2026): migration `202611250004_ai_chats` (AiConversation, AiMessage). Chats are private per login, store only the question and answer (with sources), give the model the last 10 messages as context while every answer re-reads live data through tools, show when each answer was given, and are deleted by the user or automatically after 90 days. Failed answers are not saved. Verified: new tests AI-C1..C4 plus existing AI tests 9/9; finance suite 107/110 (only the known historical FIN-02, FIN-10, P4C-03); unit 69/69; delivery-book browser 4/4; layout audit 0 issues on /ask.
WhatsApp inbox (25 Nov 2026): migrations `202611250005_whatsapp_inbox` (media id / mime type, owner replies via `sentBy`) and `202611250006_whatsapp_read_marks` (read state kept in an append-only table because WhatsApp messages are immutable; the unused `readAt` column from 0005 was dropped). `/inbox` (owner only): chats per number with unread counts, photos / voice notes / videos fetched from Meta on demand, automatic messages labelled, delivery ticks, typed replies only within 24 hours of the shop's last message and never to a number that opted out. Menu badge and attention item for unread replies. Verified: WA-IN1..4 plus existing WhatsApp and provider-contract tests 19/19; browser check of list, chat, photo and reply; layout audit 0 issues. Note: running a second `next start` on the same `.next` folder stops the demo app; run one at a time.
Share on WhatsApp (28 Nov 2026): client chose to send WhatsApp himself from his Business app. Added share buttons (receipt, due reminder, payment), public shop statement `/s/<token>`, automatic WhatsApp disabled in the demo explicitly (Next.js would otherwise read WHATSAPP_PROVIDER from the developer .env), inbox menu hidden when disabled. Fixed Ask AI report trimming dropping summary figures on large reports (AI-01 had started failing on the grown test database). Verified: unit 72/72; finance 110/114 with only the known FIN-02, FIN-10, P4C-03 failing plus AI-01 now fixed (ask-ai + ai-chats 9/9); delivery-book browser 4/4; browser check of all three share messages and the statement page; layout audit 0 issues after enlarging two inline link tap areas.
Owner-only drivers (28 Nov 2026): drivers can be added without a login (name only) and from Staff & salary; demo drivers Suresh and Imran have no login. Verified: BK-16 (no account row, owner enters a receipt for him, password-without-email refused, drivers cannot add drivers, staff driver linked); delivery book 16/16; unit 72/72; browser check of add driver, driver page, receipt driver list and the staff tick box; layout audit 0 issues.
First-week owner needs (28 Nov 2026): migration `202611280001_business_expenses`; Expenses page with categories incl. Miscellaneous counted in profit; attendance week grid and month calendar; Download page (PDF print page + Excel CSV) for 8 reports; light theme default and installable-app polish. Verified: BK-17 (shop expenses + profit + cancel + driver refused), BK-18 (report figures: receipts, attendance A marks, salary with absent cut, profit lines), BK-U17 (CSV ₹, formula guard, periods); unit 73/73; delivery book 18/18; browser check on a 390px phone in dark mode (opens light, 16px inputs, expense saved, week-grid tap, calendar, Excel download, PDF prints only after the report loads); layout audit 0 issues.
Bill picture and rates (28 Nov 2026): migration `202611280002_receipt_birds`. Bill PNG in the owner's format, shared via the phone share sheet; suggested rate = newest of set rate and last receipt rate; birds on receipts. Verified: BK-19 (suggested rate follows the last receipt, the owner's newer set rate wins, birds stored, 400.40 kg × 113 = 45,245.20); delivery book 19/19; unit 73/73; browser: receipt with birds and cash, bill PNG generated and checked (3,810.80 + 45,245.20 − 20 = 49,036.00).
No signature, no links (28 Nov 2026): migration `202611280003_signature_optional`. Signature section removed from the receipt form; shares carry only the bill / text without links. Tests changed to the owner's new rule (BK-U5, BK-03, BK-10, BK-E1), other assertions unchanged. Verified: unit 73/73; delivery book 19/19; finance 115/118 (known FIN-02, FIN-10, P4C-03 only); delivery-book browser 4/4; screen check: no signature section, receipt saves, no signature on the receipt, bill button present, text without link.
