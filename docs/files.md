# Created files

Source, configuration, migration, tests and documentation created during Phase 1. Generated dependencies, local credentials, compiler output and original media are omitted.

- `.env.example`
- `.gitignore`
- `README.md`
- `compose.yaml`
- `docs/architecture.md`
- `docs/business-rules.md`
- `docs/database.md`
- `docs/deployment.md`
- `docs/local-fallback.md`
- `docs/permissions.md`
- `docs/progress.md`
- `docs/requirements.md`
- `docs/roadmap.md`
- `docs/testing.md`
- `eslint.config.mjs`
- `next-env.d.ts`
- `next.config.mjs`
- `package-lock.json`
- `package.json`
- `playwright.config.ts`
- `postcss.config.mjs`
- `prisma.config.ts`
- `prisma/migrations/202610300001_foundation/migration.sql`
- `prisma/migrations/migration_lock.toml`
- `prisma/schema.prisma`
- `scripts/create-user.ts`
- `scripts/db-check.ts`
- `scripts/local-db.mjs`
- `scripts/run-admin.mjs`
- `scripts/seed.ts`
- `scripts/setup-env.mjs`
- `scripts/setup-wasm.mjs`
- `src/app/(workspace)/[module]/page.tsx`
- `src/app/(workspace)/audit/page.tsx`
- `src/app/(workspace)/dashboard/page.tsx`
- `src/app/(workspace)/layout.tsx`
- `src/app/api/audit/route.ts`
- `src/app/api/auth/[...all]/route.ts`
- `src/app/api/dashboard/route.ts`
- `src/app/error.tsx`
- `src/app/forbidden/page.tsx`
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/loading.tsx`
- `src/app/login/page.tsx`
- `src/app/not-found.tsx`
- `src/app/page.tsx`
- `src/components/login-form.tsx`
- `src/components/sign-out.tsx`
- `src/lib/auth-client.ts`
- `src/lib/auth.ts`
- `src/lib/dashboard.ts`
- `src/lib/db.ts`
- `src/lib/permissions.ts`
- `src/lib/session.ts`
- `tailwind.config.ts`
- `tests/e2e/foundation.spec.ts`
- `tests/integration/database.test.ts`
- `tests/unit/dashboard.test.ts`
- `tests/unit/permissions.test.ts`
- `tsconfig.json`
- `vitest.config.ts`
- `vitest.integration.config.ts`

## Phase 2 additions and extensions

Phase 1 files above remain. The following files implement Phase 2; generated credentials/dependencies/data/build output are excluded.

- `prisma/migrations/202610300002_trading/migration.sql`: additive trading models, ledger/history immutability and write lock.
- `prisma/migrations/202610300003_trading_integrity/migration.sql`: relational and unit/outcome integrity guards.
- `src/lib/trading/validation.ts`, `math.ts`, `service.ts`, `queries.ts`: command validation, exact quantities, transactional business operations and authorised read projections.
- `src/app/api/trading/[resource]/route.ts`: authenticated query/command HTTP interface.
- `src/components/trading/common.tsx`, `types.ts`, `masters.tsx`, `orders.tsx`, `logistics.tsx`, `workspace.tsx`: reusable operational forms, tables, rate/order/purchase/stock/dispatch/delivery screens.
- `src/components/navigation-link.tsx`: current-route navigation state.
- `src/app/(workspace)/demo/page.tsx`: isolated owner-only original fixture dashboard.
- `scripts/native-db.mjs`, `scripts/seed-trading.ts`: native local database startup and optional sample master provisioning.
- `tests/unit/trading.test.ts`, `tests/integration/trading.test.ts`, `tests/e2e/trading.spec.ts`: business-rule, native database and desktop/mobile workflow validation.
- `docs/UAT-Phase2.md`, `docs/evidence/*`: ten executed acceptance scenarios, migration preservation, fixture record IDs and screenshots.

Existing schema, workspace routes/navigation/dashboard, dashboard API, permissions, styles, package scripts, local database helper, foundation browser assertions and required documentation were extended in place. The original foundation migration and authentication implementation are preserved.

## Independent Phase 1/2 audit additions

- `docs/PHASE-1-2-AUDIT.md`, `docs/UAT-Phase1-2.md`, `docs/PHASE-3-READINESS.md`: current findings, executed acceptance and NOT READY decision.
- `tests/audit/trading-audit.test.ts`, `vitest.audit.config.ts`, package script `test:audit`: twelve targeted database/business checks (nine currently failing).
- `tests/e2e/audit.spec.ts`: desktop/mobile screen, session, role, throttling, retry/empty-state and device-storage tests.
- `docs/evidence/audit/`: sanitized results, database inspection, observed synthetic defect records and screen captures. Raw browser traces with potential session data remain ignored locally.

No application source or migration was changed during the audit. Baseline documentation was annotated to distinguish historical passes from the expanded failing acceptance scope.
