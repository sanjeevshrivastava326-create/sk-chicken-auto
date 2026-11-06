# Phase 2 verification evidence

**Historical baseline evidence:** the later [Phase 1/2 audit](PHASE-1-2-AUDIT.md) found additional failures. Current Phase 3 status is NOT READY; use [combined UAT](UAT-Phase1-2.md) for the expanded results.

Execution date: 30 October 2026. Development engine: native PostgreSQL 16.15; Node 24.22.1. Synthetic records only.

| Check                    | Observed result                                                 |
| ------------------------ | --------------------------------------------------------------- |
| npm run lint             | Exit 0, no warnings                                             |
| npm run typecheck        | Exit 0                                                          |
| npm test                 | 27 passed, 3 files                                              |
| npm run test:integration | 16 passed, 2 files; final run 5.25 seconds                      |
| npm run build            | Exit 0, optimized production build generated                    |
| npm run test:e2e         | 20 passed in 58.4 seconds, desktop Chrome and Pixel 7 emulation |
| npm run format:check     | All matched files formatted                                     |
| prisma migrate status    | 3 migrations applied; database schema up to date                |
| npm audit                | 0 vulnerabilities; system CA trust enabled                      |

The two Phase 2 migrations were also applied over an existing Phase 1 database. [Native upgrade evidence](evidence/native-upgrade.json) preserves the matching before/after user and audit values. [Integration evidence](evidence/phase2-integration.json) records the ten UAT scenario results, native engine version and database record IDs.

Screenshots from the final successful browser run, inspected after capture:

- [Desktop loading summary](evidence/desktop-phase2-loading.png)
- [Desktop delivery outcome](evidence/desktop-phase2-delivery.png)
- [Desktop stock reconciliation](evidence/desktop-phase2-reconciliation.png)
- [Mobile loading summary](evidence/mobile-phase2-loading.png)
- [Mobile delivery outcome](evidence/mobile-phase2-delivery.png)
- [Mobile stock reconciliation](evidence/mobile-phase2-reconciliation.png)

The stock screenshots wait for visible 520.000 warehouse/available and 480.000 delivered values. Browser tests run against the built application and database, including offline network toggling for draft save/restore. Tables intentionally scroll horizontally on narrow screens; the mobile page overflow assertion passes. These captures do not establish physical-device or printer acceptance.

Expected test logs include invalid-password/hostile-origin rejection messages. Non-failing local compiler and pg-driver deprecation warnings are documented in progress.md. Manual Not Tested items and all scenario steps are in [UAT-Phase2.md](UAT-Phase2.md).
