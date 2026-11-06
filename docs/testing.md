# Phase 3C current verification - 5 November 2026

Current suites contain51 unit,16 native integration,33 targeted audit,82 financial and70 browser executions. Actual outcomes, including failed initial attempts, are in [Phase3C evidence](evidence/phase3c), [UAT](UAT-Phase3.md) and [progress](progress.md). This section supersedes earlier phase-specific counts, not their retained evidence.

New tests: tests/finance/expenses.test.ts (EXP01-08), closing.test.ts (CLOSE01-03), reporting.test.ts (REP01-03), tests/unit/reporting.test.ts and tests/e2e/phase3c.spec.ts (three scenarios on desktop and Pixel7 emulation). Existing assertions are retained. Browser confirmations use one handler per page; failed initial duplicate-handler attempts remain documented.

Windows commands use npm.cmd/npx.cmd. A missing-eslint/vitest executable is an environment failure before the tests run, never a passing test. Verify local node_modules/.bin and npm bin-links/script-shell; prefer npx.cmd --no-install for local tools. Do not disable TLS validation to resolve a registry certificate error. Start native PostgreSQL with npm.cmd run db:native, build, then npm.cmd run start for browser tests. Set PLAYWRIGHT_CHANNEL=chrome. Set VERIFICATION_EVIDENCE_DIR=docs/evidence/phase3c for verify-finance, verify-remediation and verify-local-recovery; use disposable local fixture data only. Do not re-provision credentials for ordinary startup.

# Testing

## Current Phase 3A verification

The current run passes **33 unit, 16 native integration, 33 targeted audit, 18 financial and 42 desktop/mobile browser cases (142 distinct executions)**. A further four finance browser executions verify the final navigation styling and privacy projection. Lint, typecheck, formatting and production build are required. Machine-readable actual results and failed attempts are in [phase3 evidence](evidence/phase3/test-results.json); scenario status is in [UAT-Phase3](UAT-Phase3.md).

Add `npm.cmd run test:finance` to the existing verification sequence. `node scripts/verify-finance.mjs` checks journal/source/party reconciliation and restricted privileges. Set `VERIFICATION_EVIDENCE_DIR=docs/evidence/phase3` for `verify-remediation.mjs` and `verify-local-recovery.mjs`; prior phase evidence must remain unchanged. Local verification has11 financial and17 operational/security probes. Fresh13-migration replay and identical47-table restore use a shared snapshot and UTC comparison connections. Real phone/printer/accountant/stocktake/production acceptance remains Not Tested.

The resumed setup failure (DB offline), UTC dashboard defect and timezone-only restore comparison failure are preserved in evidence and explained in the UAT. No skipped setup cases are counted as passing and no test assertions were weakened. Finance tests create fresh data; H01/H02 originals remain blocked. The pg8 adapter emits a forward-looking concurrent-query deprecation warning; pg9 upgrade requires compatibility review.

Tests run against a disposable, seeded development database. The complete Phase 1 regression suite is retained. Dashboard assertions now require live records; the original demo calculation unit tests remain for the isolated /demo page.

- Unit: role matrix and fail-closed permissions; demo isolation; exact decimal rounding, invalid numeric syntax/precision, piece/kg rules and Kolkata midnight boundaries.
- Native PostgreSQL integration: customer/supplier masters, terms restrictions, version conflicts, rates/locked orders/amendment snapshots, immutable units, partial receipts and costs, booking/reservations, 1000/500/480/20 cycle, rejected/partial deliveries, unresolved shortages, damaged returns, opening/wastage/negative stock rules, duplicate keys/dispatches, competing reservations/dispatches, multi-order atomic rollback, driver scoping, accountant read-only and real dashboard calculations.
- Browser desktop and Pixel 7 emulation: all role login/logout/audit/deactivation controls, full form-driven piece workflow, customer/supplier/product screens, purchases/receipts, orders/rate lock/reservation, dispatch planning UI, driver capture, device draft save/restore with explicit offline network toggle, owner return receipt and reconciliation, kg order screen, origin protection and all Accountant read screens.
- Migration upgrade: Prisma Migrate applied Phase 2 to a separate Phase 1 native database with an existing user/audit record; equality verified before/after. Fresh native migration also verified.

Commands: npm run lint; npm run typecheck; npm test; npm run test:integration; npm run build; npm run start (separate terminal); PLAYWRIGHT_CHANNEL=chrome npm run test:e2e; npm run format:check. Use PowerShell environment syntax from README on Windows. Native PostgreSQL is required for Phase 2 acceptance. Tests create uniquely named records and retain their audit/history rather than deleting business data.

Integration evidence is generated in test-results/phase2-integration-evidence.json. Playwright clears test-results at run start, so archive that file after integration execution. Selected evidence is retained in docs/evidence; the test source maps UAT01-UAT10 to executable cases. Detailed measured results, execution dates, manual Not Tested items and known limitations are in UAT-Phase2.md and progress.md.

Not claimed: real-device/printer/business-owner pilot acceptance; service-worker/background sync or offline login; accounting/tax invoice correctness; payment, WhatsApp or AI integrations; full production security, restoration, load/performance or availability certification. No action in this phase sends a real message or moves money.

## Independent Phase 1/2 audit suite

Run `npm run test:audit` for `tests/audit/trading-audit.test.ts`. It asserts stronger business/database invariants and currently has 9 failing and 3 passing tests. `tests/e2e/audit.spec.ts` adds all-screen render/error/empty-state checks, cookie/session/role/throttle checks and device-storage failure handling; the corrected audit run has 6 passes and 2 failures. The original 20 browser cases passed in the full run. These failures are documented defects, not expected-success tests. Do not omit the audit suite from the Phase 3 readiness gate.

Current evidence and limitations: PHASE-1-2-AUDIT.md, UAT-Phase1-2.md, PHASE-3-READINESS.md and evidence/audit/. Browser audit errors are scoped to main content so Next's route announcer is not misclassified. Direct DB probes roll back deliberately. All audit commands require a disposable native development database. No production tests or Phase 3 work were performed.

## Phase 2.1 retest, 31 October 2026

Current suites: 27 unit, 16 integration, 21 audit/remediation, 30 browser tests passed. Browser tests exercise desktop Chrome and Pixel 7 emulation against the production build. Original nine targeted and two browser failures now pass. Nine native cases cover approval, unit consistency, residual costing, database privilege/immutability/availability boundaries, search, actor/time and a 1001-product catalog. New browser cases verify successful server posting despite a blocked device-draft cleanup. No assertion was skipped or weakened; the return-button selector follows its corrected text.

Run `npm.cmd run test:audit` as well as the existing commands. Use `node scripts/verify-remediation.mjs` for independent DB probes and historical detection; `node scripts/verify-local-recovery.mjs` for a local isolated recovery/fresh migration drill. Both require non-production synthetic data; scripts use .env.admin only for scoped administrative verification. Do not run against production. All 32 restored table hashes matched and all six migrations applied fresh. See evidence/remediation/test-results.json, database.json and restore.json.

Formal UAT remains Blocked for H01/H02 historical disposition, even when all automated tests pass. Real devices/printers, physical stocktake, production ingress/accessibility and workload benchmarks remain Not Tested. UAT-Phase1-2.md is the current acceptance record; prior audit artifacts are retained unchanged as historical evidence.

## Phase 2.2 executed acceptance, 1 November 2026

Current suite sizes/results: 27 unit, 16 integration, 33 native targeted and 38 production-server browser tests; all pass with zero skipped/flaky cases. Lint, types, formatting/build and 17 independent DB probes pass. Original tests remain intact. New HIST-01..12 and HIST-UI-01..04 cover live historical detection, real/unknown versus fixture controls, evidenced correction/rejection, Owner-only decisions, immutable originals, duplicate/concurrent decisions, custody/cost reconciliation, reports and direct API permissions. Screenshots were inspected on both viewports.

`verify-local-recovery.mjs` now exports one repeatable-read snapshot for pg_dump and source hash comparisons, preventing false mismatch from concurrent login/session changes. Seven migrations apply fresh; all 35 restored tables match. The prior failed live-session comparison is retained as evidence. See evidence/phase2.2 and UAT-Phase1-2.md for executed results and manual Not Tested cases. No production certification or Phase 3 implementation is claimed.

## Phase 3B verification

37 unit +16 integration +33 audit +36 financial +50 browser =172 passing cases. Run `npm.cmd run lint`, `typecheck`, `test`, `test:integration`, `test:audit`, `test:finance`, `build`, `test:e2e`, `format:check`. Start native DB and production app first; set PLAYWRIGHT_CHANNEL=chrome. Run suites that alter synthetic fixtures sequentially. Set VERIFICATION_EVIDENCE_DIR=docs/evidence/phase3b for verify-finance, verify-remediation and verify-local-recovery. Final finance19 and operational17 probes pass; fresh17 migrations and55 restored tables verified. Original phase evidence stays immutable. UATB-series maps all27 required business scenarios plus cash chronology to tests; physical/production checks stay Not Tested. See evidence/phase3b/test-results.json for execution details and failed attempts.

## Phase 4A

`tests/unit/gateway.test.ts` (adapter/signature/config), `tests/finance/gateway.test.ts` (13 DB cases, mock provider), `tests/e2e/gateway.spec.ts` (4 browser cases). Browser tests need `PAYMENT_PROVIDER=mock`, `RAZORPAY_WEBHOOK_SECRET` and `ALLOW_MOCK_PROVIDER=true` in the local runtime `.env`. Set `VERIFICATION_EVIDENCE_DIR=docs/evidence/phase4` for verifiers. A full browser run rewrites Phase 3C screenshots/PDFs; restore them from the checkpoint afterwards. Razorpay test-mode cases P4-R01..06 need `rzp_test_` keys and a public TLS webhook URL.

## Phase 4B

`tests/unit/whatsapp.test.ts` (5), `tests/finance/whatsapp.test.ts` (9 DB cases, mock provider) and `tests/e2e/whatsapp.spec.ts` (4 browser cases). Local `.env` needs `WHATSAPP_PROVIDER=mock`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` and `DOCUMENT_LINK_SECRET` (random test-only values). WA-04 needs a retained overdue synthetic invoice. Meta test-mode cases P4-W01..05 need Meta app credentials and a public HTTPS URL.
