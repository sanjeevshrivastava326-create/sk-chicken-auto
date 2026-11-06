# Phase 2.2 final remediation

**Completed and verified for Phase 3 DEVELOPMENT readiness**, 1 November 2026, after checkpoint `818686f`. Phase 3 has not started. This document supersedes the historical-data disposition requirement in Phase 2.1: the user's Phase 2.2 instruction explicitly accepts a verified, non-destructive exception workflow as the development readiness control. It does not authorise invented weights, physical stock findings or business loss approvals.

## Implemented controls

- Additive migration `202610310004_historical_review` creates immutable provenance, captured exceptions and Owner review events. Seven migrations total; prior applied migration bytes are preserved. A syntax error in the initial new migration attempt rolled back its entire transaction, was marked rolled back in Prisma, and the corrected migration applied successfully. No partial migration or historical source edit was retained.
- Exact retained evidence identifies H01 (delivery `cmvuw88as003dqk7gm4woazyz`, 10 kg recorded/9 kg measured) and H02 (discrepancy `cmvuw882z000zqk7gjocx2i14`, driver-approved 10 pieces) as automated audit fixtures. Proof: `docs/evidence/audit/observed-records.json`, checkpoint `02f3ed8`. Names/prefixes are never used to infer provenance. Unproven records default UNKNOWN and receive real-business safeguards.
- Both original fixtures remain FLAGGED, with immutable snapshots and a billing hold. Their quantities, approvals and movement history are untouched. No real Owner decision is fabricated. This is controlled isolation from billing, not a physical write-off or approved loss.
- `/exceptions` supports Owner scanning, START review, evidenced KG correction, loss approval/rejection and permanent quarantine of proven fixtures. Accountant may inspect; Sales/Driver cannot access review APIs or decisions. A separate review status never rewrites the source delivery lifecycle.
- Review events require expected sequence, stable request ID, reason, evidence, reviewer and timestamp. The database validates decisions and active Owner identity, captures original values, locks the exception and prevents mutation/deletion. Service transactions also serialize on TradingLock and record the normal audit/operation/order history.
- An evidenced KG correction confirms the original quantity or reduces it; it never guesses between 9 and 10. The authoritative measured weight equals the reviewed delivered KG. A reduction transfers the exact difference from DELIVERED to RETURN_PENDING, preserving original lot/cost allocation and generating a return requiring physical receipt. Increases require separate verified fulfilment and remain unsupported here.
- Approving a historical loss preserves the original unauthorised record and adds the independent Owner decision without posting waste twice. Rejecting it moves WASTE back to TRANSIT and creates an unresolved custody discrepancy; this does not claim missing stock was found. Normal Owner classification and return receipt remain required.
- `DeliveryBillingReadiness` checks live contradictions even before scanning, registered exceptions, unresolved custody and net ledger quantity. Unresolved, rejected and fixture-quarantined outcomes have no authoritative billing quantity. Approved quantities must equal the net ledger. Operational quantities are always retained in stock reports; the dashboard and stock screen expose live holds.
- `requireInvoiceReadyDelivery` acquires the trading lock and validates this gate inside a caller's transaction. Phase 3 must use this function for every billing posting, consume its authoritative quantity and preserve the review/source reference; a browser flag or original cached operation result is insufficient. No invoice code exists yet.
- Orders, daily delivered figures and stock use net movement quantities after correction. A reduced delivery can leave an order partially delivered without reopening its completed trip.

## Test fixture policy

Normal fixture generation continues using valid guarded APIs. Rejection tests retain conflicting payloads. New `tests/helpers/historical.ts` explicitly simulates a pre-remediation import only on newly created disposable loopback fixtures: a local admin transaction temporarily disables the relevant source immutability/approval trigger, changes that fresh fixture, and re-enables the trigger before commit. Rollback restores everything on failure. The helper refuses production and non-loopback databases. It never edits H01/H02 or any pre-existing transaction. Independent checks confirm no trigger remains disabled. These test-only invalid sources intentionally remain available for future rejection/review tests.

A deliberate UNKNOWN-provenance case verifies that a record cannot be labelled a fixture by the runtime or Owner UI. Its test origin is documented in the helper, but is deliberately absent from the trusted registry; it stays blocked. Do not use this development database as production opening stock or import its fixtures into financial ledgers.

## Bounded correction policy

KG reductions require evidence that the difference is return custody. A weight shortfall with no evidenced return must stay on hold; the user must not choose a reduction merely to balance stock. Rejected historical decisions are terminal and remain blocked even if later custody is resolved. A future separately specified appeal/re-review workflow is required to release a rejected record. These restrictions are safe holds, not silent financial assumptions.

No bulk deletion, business-source overwrite, balancing adjustment, automatic loss validation, payment, invoice or other Phase 3 feature was introduced.

## Verification and remaining gates

See `docs/evidence/phase2.2/test-results.json`, `database.json`, `restore.json` and `docs/UAT-Phase1-2.md` for final executed results. Earlier audit evidence is retained unchanged. Initial new-test failures (wrong return-record lookup and missing test-helper import) were fixed without changing production semantics, weakening assertions or skipping cases.

Remaining production acceptance: physical stocktake and scale evidence, employee phones/offline field workflow, printers, business Owner pilot sign-off, production HTTPS/session/nonce-CSP/ingress controls, recovery rehearsal, accounting approval of cost rounding, and long-ledger/peak-write benchmarks. F13/F15/F18 remain deferred. No production readiness is claimed.

## Final executed outcome

114 automated cases pass: 27 unit, 16 integration, 33 targeted (21 original plus 12 new), and 38 browser (30 original plus eight new). No failed, skipped or flaky cases remain. Lint, types, formatting and production build pass. Independent DB probes: 17/17 pass. Fresh deployment: seven migrations. Isolated restore: all 35 table counts/hashes match.

A recovery-verification race was found during the last browser run: source Session and RateLimit changed after the dump. The initial failed comparator output is retained in `evidence/phase2.2/restore-before-snapshot-fix.json`. The helper now exports a repeatable-read snapshot shared by pg_dump and source hash queries; the rerun passes. This corrects the verifier, not source data. References: [PostgreSQL 16 pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html) and [snapshot synchronisation](https://www.postgresql.org/docs/16/functions-admin.html#FUNCTIONS-SNAPSHOT-SYNCHRONIZATION).

Final retained development fixture inspection: 60 KG contradictions and 11 historical loss sources (including the original two) after repeated explicit legacy-import tests. Registry origins: 66 AUTOMATED_TEST, five deliberate UNKNOWN-origin tests. Decisions: 29 KG corrections, five independent loss approvals, ten rejections, five permanent fixture quarantines, 15 under review, seven FLAGGED. All 37 held sources are non-billable; 34 separately approved synthetic test sources reconcile to an authoritative quantity. Original H01/H02 are among the FLAGGED holds, with zero source edits and no Owner decision. Counts are a dated development snapshot, not business metrics, and grow when tests are rerun.

Final audit closure: Critical 1 fixed/0 outstanding development blockers; High 6 fixed/0 outstanding; Medium 6 fixed/3 deferred (F13/F15/F18); Low 2 fixed/0 deferred. The two original source defects are safely controlled, not relabelled factually correct. See [readiness](PHASE-3-READINESS.md) for the mandatory future invoice gate and production limitations.

Pre-checkpoint hygiene: staged files contain no configured private values, all seven staged migration files match working/applied bytes, and 35 built browser JavaScript files contain no configured secret values. Original SKC.mp4 remains untracked and untouched.
