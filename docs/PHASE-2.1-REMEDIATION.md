> Historical Phase 2.1 record. Its disposition blockers are superseded by the verified non-destructive Phase 2.2 workflow; see [current remediation](PHASE-2.2-REMEDIATION.md) and [readiness](PHASE-3-READINESS.md). Original findings and results below remain preserved.

# Phase 2.1 audit remediation

Review date: 31 October 2026. Starting checkpoint: `02f3ed8`. No previously completed remediation was found. Phase 1 and working Phase 2 modules were preserved; Phase 3 was not started.

**Implementation and automated regression work is verified. Formal Phase 2.1 acceptance remains BLOCKED / NOT READY because two historical audit fixtures still need an authorised disposition.** Detection is not correction. See H01/H02 in [combined UAT](UAT-Phase1-2.md).

## Defect disposition

“Closed” below means the implementation fix was executed/verified. “Partial” retains an explicit outstanding condition; it is not counted as closed.

| Finding | Severity | Disposition | Implemented and verified                                                                                                                       | Outstanding                                                                                               |
| ------- | -------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| F01     | Critical | Partial     | KG receipt, loading and delivery reject contradictory measured weights in service and DB; consistent KG flow passes                            | H01: preserve and obtain evidence-backed disposition of legacy 10 kg/9 kg fixture                         |
| F02     | High     | Partial     | Driver reports loss into an open exception, with stock retained in TRANSIT; Owner-only classification; DB approval/loss guards; safe retries   | H02: independent Owner review/disposition of legacy driver-approved loss                                  |
| F03     | High     | Closed      | Receipt cost allocated from rounded cumulative purchase-line cost; immutable movement costs carry FIFO/residual amounts; all buckets reconcile | Accounting sign-off on documented rounding policy before production                                       |
| F04     | High     | Closed      | Service and DB reject new loading on completed trips; old drafts can be cancelled but cannot reopen a trip                                     | None                                                                                                      |
| F05     | High     | Closed      | Lot/receipt/product and dispatch/movement links guarded; reservation product guarded; posted source lines immutable                            | None                                                                                                      |
| F06     | High     | Closed      | Lot costs and movement costs immutable; posted purchase source rate immutable; forbidden even under migration-identity rollback probes         | Future cost corrections require explicit adjustment design, not source edits                              |
| F07     | High     | Closed      | Restricted runtime role; separate ignored .env.admin; no runtime admin password, DDL, TRUNCATE, cost update or role memberships                | Re-provision equivalent grants in deployment; never ship .env.admin with app                              |
| F08     | Medium   | Closed      | Cancellation reason, actor FK and timestamp retained; immutable operation result and audit link                                                | Historical pre-fix cancellation reasons cannot be recovered from hashes                                   |
| F09     | Medium   | Closed      | Product deactivation rejected for open procurement                                                                                             | None                                                                                                      |
| F10     | Medium   | Closed      | Rate/movement/delivery search applied; rate pagination uses actual result lengths                                                              | None                                                                                                      |
| F11     | Medium   | Closed      | Storage quota/permission errors visible; no false draft success; server success survives cleanup failure, with delivery resubmission disabled  | Offline reload/background sync remains out of scope                                                       |
| F12     | Medium   | Closed      | Silent 1000-row catalog truncation removed; test verifies 1001 active products                                                                 | Paginated/async master selection is a future scaling improvement                                          |
| F13     | Medium   | Partial     | Opening a record focuses and scrolls to its detail                                                                                             | Long lists/forms and wide mobile tables still need real-device UX refinement                              |
| F14     | Medium   | Closed      | Owner audit search/pagination, entity/request IDs and expandable immutable trading result                                                      | Full-text search of every nested historical field is not implemented                                      |
| F15     | Medium   | Partial     | Production CSP no longer allows eval                                                                                                           | Nonce CSP, HTTPS/trusted ingress and full production security verification remain                         |
| F18     | Medium   | Partial     | Stock quantities use grouped DB aggregates; dashboard uses grouped totals instead of per-product ledger reads                                  | Global trading write lock retained; real workload benchmark and remaining report scaling work outstanding |
| F16     | Low      | Closed      | Demo page no longer says Phase 2 delivery is unavailable                                                                                       | None                                                                                                      |
| F17     | Low      | Closed      | Return action says “Verify and post return”, covering saleable and damaged outcomes                                                            | None                                                                                                      |

Formal closure totals: **Critical 0 closed / 1 partial; High 5 closed / 1 partial; Medium 6 closed / 3 partial; Low 2 closed / 0 open.** All seven Critical/High new-write defects have implementation fixes; historical closure is deliberately separate.

## Database upgrade and cost policy

Three additive migrations were applied:

1. `202610310001_remediation`: allocated receipt costs, immutable movement costs, dispatch cancellation fields, KG/link/cost/approval/trip guards. Existing stock quantities, rates and delivery outcomes were preserved. Historical cost columns were derived by a transactional replay in movement order; only new columns were populated. Named immutable triggers were disabled solely inside that migration transaction and re-enabled before commit. An impossible replay aborts the migration.
2. `202610310002_posted_guards`: protects receipted purchase lines, dispatched order/load lines and reservation product identity; only Owner may post WASTE. Adds an immutable system audit event for the cost allocation migration.
3. `202610310003_availability_guards`: product row locks and DB guards prevent direct SQL reservations/warehouse outflows from consuming unavailable/reserved stock.

Original migration SQL semantics are unchanged. `.gitattributes` preserves SQL bytes because Prisma checksums are byte-sensitive. The foundation SQL had previously been normalised by Git differently from its deployed CRLF working copy; this checkpoint stores the actual deployed bytes, without changing SQL statements or the applied migration. All six deployed checksums match the files.

Receipt allocation = round(cumulative received quantity x agreed rate, 2) minus previously allocated cumulative cost. For 0.003 kg at INR 5 received in three lots, allocations are INR 0.01, 0.00, 0.01. Physical stock costing follows these allocations. A transfer takes round(remaining source-bucket cost x transfer quantity / remaining source-bucket quantity, 2); the final transfer takes the full remaining cost. FIFO still chooses lots. Warehouse reports sum movement costs, not independently rounded receipt values or editable totals. A tiny lot may legitimately carry zero paise after allocation. No invoice, payment, tax or ledger entry is created.

Original TradingOperation JSON responses remain immutable historical snapshots, including pre-upgrade receipt cost displays. Current purchase/stock reads use the new allocated costs. Consumers of future accounting must use current approved receipt/movement values, not old cached operation JSON as accounting entries.

## Verification

- Unit: 27 passed.
- Existing native integration: 16 passed, including the 1000 received / 500 reserved and dispatched / 480 delivered / 20 returned cycle; final warehouse 520 and delivered 480.
- Targeted native audit/remediation: 21 passed (12 original assertions plus nine new cases). Original nine failing assertions are now green.
- Browser: 30 passed on desktop Chrome and Pixel 7 emulation. Original two failing storage checks pass; two new cleanup-failure checks pass. Existing forms, roles, retries and navigation remain exercised.
- Independent DB inspection: 12 passed. Admin-identity probes prove triggers reject mutations beyond runtime grants. Every lot/bucket has nonnegative stock/cost; empty buckets carry zero cost; all receipt allocations reconcile; no negative available stock or product/lot mismatches.
- Fresh migration and local recovery: all six migrations applied to an isolated fresh DB; all 32 tables in an isolated restore match counts and full-row hashes. Backup remains ignored under .local; no production recovery certification.
- Lint, types, formatting and production build are recorded in the final [test evidence](evidence/remediation/test-results.json). Compiler fallback and upstream pg deprecation warnings are not hidden; builds/tests still exit successfully.
- All 14 implemented owner routes rendered at both viewports; current screenshots retained. Additional visual inspection covered desktop dashboard, mobile audit and mobile draft error. Real phones, printers, physical stocktake, ingress and peak-load benchmark are Not Tested.

Original audit and UAT evidence is retained under `docs/evidence/audit`. Current results are under `docs/evidence/remediation`. Tests were not skipped or weakened. The existing return button selector was updated solely for its new wording.

## Exact remaining steps

1. Owner/business reviewer must decide the disposition of H01 delivery `cmvuw88as003dqk7gm4woazyz` and H02 discrepancy `cmvuw882z000zqk7gjocx2i14`. Both are synthetic records from the prior audit; they must never be imported as business opening balances. Use an approved audit-fixture archival/disposition or append-only reviewed correction, recording actor, reason, timestamp and evidence. Do not infer a physical weight or approve a loss on behalf of an employee.
2. Implement and execute that approved disposition, retaining source facts. This session added detection and warnings, not a historical correction/archival workflow. Rerun `node scripts/verify-remediation.mjs`; `phase3Ready` must become true under the agreed disposition and UAT H01/H02 must close with evidence.
3. Rerun all suites and build, update UAT/readiness, then checkpoint. Only after those gates may Phase 3 design/implementation start.
4. Keep F13/F15/F18 tracked for mobile usability, production security and capacity acceptance. They are not claimed fixed or production-tested.

## Local commands and secret separation

Existing workspace: start `npm.cmd run db:native` if needed; run `npm.cmd run db:migrate`, then `npm.cmd run dev` (or build/start). `.env` now has runtime credentials only. Prisma CLI loads migration credentials from ignored `.env.admin`. Keep that file off runtime deployment hosts and restrict OS access.

Fresh setup: `npm.cmd run setup:env`; start native PostgreSQL or `docker compose --env-file .env.admin up -d db`; run `npm.cmd run db:migrate`; `node scripts/provision-runtime.mjs`; then seed. Provisioning rotates the runtime password, so restart application processes afterward. It is loopback-development-only and rejects unexpected role memberships. Do not print or commit either environment file.

Verification commands: `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd test`, `npm.cmd run test:integration`, `npm.cmd run test:audit`, `npm.cmd run build`, `npm.cmd run test:e2e` against the started production build, `npm.cmd run format:check`. Windows browser tests use `$env:PLAYWRIGHT_CHANNEL='chrome'`. `node scripts/verify-remediation.mjs` performs runtime/admin rollback probes and records readiness; its exit code reflects automated integrity probes, while its JSON explicitly reports historical blockers. `node scripts/verify-local-recovery.mjs` creates isolated local verification databases and an ignored backup; it does not delete or overwrite the working DB.

Git uses `git --git-dir=.local/checkpoint.git --work-tree=.` because the environment blocks writes to the original .git index. Original SKC.mp4 remains untracked and untouched. The final checkpoint is identifiable by the message `Remediate Phase 2.1 controls and retain historical readiness blockers`.
