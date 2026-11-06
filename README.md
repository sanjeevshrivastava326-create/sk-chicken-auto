# SK Chicken

SK Chicken is a single-business management application. Phase 1 authentication and Phase 2 trading operations are implemented. Accounting, tax invoices, payments, cash denominations and integrations remain in later phases. Do not use provisional order values as collected revenue or realised profit.

**Audit status: NOT READY for Phase 3.** [Phase 2.1 remediation](docs/PHASE-2.1-REMEDIATION.md) fixes the original write-path defects, with 94 automated tests passing. Two retained historical audit fixtures still need authorised disposition. See [current UAT](docs/UAT-Phase1-2.md) and [readiness gates](docs/PHASE-3-READINESS.md).

## Local development

Requires Node 24 and PostgreSQL 16+ (or the development Docker PostgreSQL service). In Windows PowerShell use npm.cmd if execution policy blocks npm.ps1.

```powershell
npm ci
npm run setup:env
# Configure runtime .env and migration .env.admin for native PostgreSQL, or:
docker compose --env-file .env.admin up -d db
npm run db:generate
npm run db:migrate
node scripts/provision-runtime.mjs
npm run db:seed
npm run db:seed:trading
npm run dev
```

`setup:env` refuses to overwrite existing .env or .env.admin files. Provisioning creates/rotates the restricted runtime role after migrations; restart any app process afterward. Keep .env.admin off runtime deployment hosts. Keep DATABASE_URL, BETTER_AUTH_SECRET and SEED_PASSWORD private. Demo account provisioning requires ALLOW_DEMO_SEED=true and is blocked in production. Trading sample seeding adds two products, one customer and one supplier; it posts no inventory, balances or payments.

Open http://127.0.0.1:3000. Development accounts: owner/sales/driver/accountant@skchicken.local. Use the generated SEED_PASSWORD in the ignored .env; no password is committed.

## This Windows workspace

Native PostgreSQL 16.15 is installed at `C:/Program Files/PostgreSQL/16/bin`, outside PATH. An isolated cluster is initialized in `.local/native-pgdata`, bound to 127.0.0.1:5434. The configured database is `skchicken_phase2`.

```powershell
# Terminal 1 (if the native DB is not already running)
npm.cmd run db:native

# Terminal 2
npm.cmd run db:migrate
npm.cmd run db:seed
npm.cmd run db:seed:trading
npm.cmd run dev
```

The development build uses the local WASM compiler fallback. If reinstalling in this restricted environment, use `npm ci --ignore-scripts`, then `npm run setup:wasm` and `npm run db:generate`. Do not disable TLS validation; use `$env:NODE_OPTIONS='--use-system-ca'` for corporate certificates. Native SWC is preferred on an unrestricted deployment host. See docs/local-fallback.md.

## Verification

```powershell
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:audit
node scripts/verify-remediation.mjs
npm run build
# Terminal 3: start the built app, so browser tests reuse it
npm run start
# Terminal 4
$env:PLAYWRIGHT_CHANNEL='chrome'
npm run test:e2e
npm run format:check
```

Tests require a disposable, seeded database. Integration tests create uniquely named test records and preserve history. Browser tests clear login throttles and temporarily deactivate a seeded user, restoring it in a finally block. Standard Playwright Chromium can be used after `npx playwright install chromium` instead of the installed Chrome channel.

The dashboard and trading screens read actual database records. The isolated Phase 1 fixture remains owner-only at /demo. Driver access is limited to assigned trips and their delivery history; Accountant access to trading is read-only.

See docs/UAT-Phase2.md for the ten acceptance scenarios and evidence; docs/progress.md for measured status; docs/business-rules.md for stock and rate rules; docs/deployment.md for deployment gates.

## Git checkpoint

The environment blocks `.git/index.lock`. A valid Git checkpoint is stored in writable `.local/checkpoint.git` (initial Phase 1 commit a6b5941). Inspect with `git --git-dir=.local/checkpoint.git --work-tree=. log`. Secrets, generated files and the original SKC.mp4 are excluded from this history. The original video is untouched.
